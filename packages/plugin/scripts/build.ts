// Builds the plugin into its .sdPlugin folder, ready for `streamdeck link` or `streamdeck pack`:
//
//   bin/plugin.js     src/plugin.ts and everything it imports, bundled with Rollup (one ES module)
//   bin/node_modules/ the native MIDI addon and what it loads at run time (scripts/native.ts)
//   control-center/   the Control Center page (packages/control-center/scripts/build-ui.ts)
//   pi/               the Property Inspector (pi/, scripts/build-pi.ts)
//   fonts/            the key font (packages/render/fonts) with its OFL.txt
//   debug/            PNGs of the Test Images pages (src/debug.ts), drawn with resvg
//   profiles/         the bundled profiles the manifest names (scripts/profile.ts)
//   LICENSE           the repository's licence
//   THIRD-PARTY-NOTICES.txt  the licences of the packages in the plugin (scripts/notices.ts)
//
// The manifest and the icons are committed in the folder; everything above is generated and
// gitignored. With --out <dir> the build goes to another folder (tests use a temporary one) and
// the committed files are copied there too. A release build (scripts/pack.ts) always goes to
// another folder: its manifest leaves out the debug aids (scripts/release.ts), so it has no
// Render Test profile and no debug/.
//
// With --bridge, bin/dev-bridge.json points the plugin at the simulator's dev bridge
// (`npm run sim`; the address from RIGLIGHT_MIDI_BRIDGE, default 127.0.0.1:7357) instead of
// the native MIDI addon, with the simulator's 5-pin interface as the default 5-pin input
// (`npm run sim -- --din --realtime` for the tuner and the beat). Never in a release build.
//
//   node packages/plugin/scripts/build.ts [--out <dir>] [--bridge]

import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import commonjsImport from '@rollup/plugin-commonjs';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import { rollup, type Plugin } from 'rollup';
import ts from 'typescript';
import { writeUi } from '../../control-center/scripts/build-ui.ts';
import { UI_FOLDER } from '../src/control-center.ts';
import { PI_FOLDER, writePi } from './build-pi.ts';
import { copyNativeModules, NATIVE_MODULE } from './native.ts';
import { NOTICES_FILE, thirdPartyNotices } from './notices.ts';
import { PACKAGE_DIR, PLUGIN_DIR, ROOT_DIR } from './paths.ts';
import { writeProfiles } from './profile.ts';
import { DEBUG_ITEMS, PNG_CLASSES, pngName } from '../src/debug.ts';
import { renderKey } from '@riglight/render';
import { initRaster, rasterize } from '../../render/test/raster.ts';
import { pluginVersion, releaseManifest, type Manifest } from './release.ts';
import { DEV_BRIDGE_FILE, type DevBridgeFile } from '../src/transport.ts';
import { BRIDGE_ENV, parseBridgeAddress } from '@riglight/midi';
import { DIN_PORT } from '@riglight/simulator';

// The CommonJS plugin's types describe a CommonJS module, so TypeScript sees the module object
// where an ES import gets the function itself.
const commonjs = ((commonjsImport as unknown as { default?: unknown }).default ??
  commonjsImport) as unknown as typeof commonjsImport.default;

/** Generated parts of the plugin folder (gitignored). */
export const GENERATED = [
  'bin',
  UI_FOLDER,
  PI_FOLDER,
  'fonts',
  'debug',
  'profiles',
  'LICENSE',
  NOTICES_FILE,
] as const;

/** The key font, which the renderer reads from ../fonts next to bin/plugin.js. */
const FONTS_DIR = join(ROOT_DIR, 'packages/render/fonts');

/** Committed parts, copied when building into another folder. */
const STATIC = ['manifest.json', 'imgs'] as const;

/**
 * Turns the repo's erasable TypeScript into JavaScript, file by file. No type checking (`tsc`
 * does that in `npm run check`) and no module rewriting: Rollup resolves the `.ts` imports.
 */
function typescript(): Plugin {
  return {
    name: 'riglight-typescript',
    transform(code, id) {
      if (!id.endsWith('.ts')) return null;
      const out = ts.transpileModule(code, {
        fileName: id,
        compilerOptions: {
          target: ts.ScriptTarget.ES2024,
          module: ts.ModuleKind.ESNext,
          verbatimModuleSyntax: true,
          sourceMap: true,
        },
      });
      return { code: out.outputText, map: out.sourceMapText ?? null };
    },
  };
}

async function bundle(outDir: string, modules: Set<string>): Promise<void> {
  const build = await rollup({
    input: join(PACKAGE_DIR, 'src/plugin.ts'),
    // A native addon is loaded from disk at run time (scripts/native.ts), never bundled.
    external: [NATIVE_MODULE],
    plugins: [
      typescript(),
      nodeResolve({ exportConditions: ['node'], preferBuiltins: true }),
      commonjs({ ignoreDynamicRequires: true }),
    ],
    onwarn(warning, warn) {
      // The SDK's dependencies have circular imports, `this` at the top level of CommonJS
      // files and `@__PURE__` comments in places Rollup can't use (zod); all harmless in the
      // bundle.
      if (
        warning.code === 'CIRCULAR_DEPENDENCY' ||
        warning.code === 'THIS_IS_UNDEFINED' ||
        warning.code === 'INVALID_ANNOTATION'
      )
        return;
      warn(warning);
    },
  });
  try {
    const { output } = await build.write({ file: join(outDir, 'bin/plugin.js'), format: 'es' });
    for (const chunk of output)
      if (chunk.type === 'chunk') chunk.moduleIds.forEach((id) => modules.add(id));
  } finally {
    await build.close();
  }
  // The .sdPlugin folder has no package.json of its own, so mark bin/ as ES modules.
  writeFileSync(join(outDir, 'bin/package.json'), '{ "type": "module" }\n');
}

function copyFonts(outDir: string): void {
  const dir = join(outDir, 'fonts');
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(FONTS_DIR)) {
    if (file.endsWith('.ttf') || file === 'OFL.txt') cpSync(join(FONTS_DIR, file), join(dir, file));
  }
}

/** The PNGs of the Test Images pages: 144 px, laid out for each key size class. */
async function writeDebugImages(outDir: string): Promise<void> {
  const dir = join(outDir, 'debug');
  mkdirSync(dir, { recursive: true });
  await initRaster();
  for (const item of DEBUG_ITEMS) {
    for (const keySize of PNG_CLASSES) {
      writeFileSync(
        join(dir, pngName(item.id, keySize)),
        rasterize(renderKey(item.view, undefined, 144, keySize)).png,
      );
    }
  }
}

export interface BuildOptions {
  /** Folder to build into (default: the plugin folder in the repo). */
  readonly outDir?: string;
  /** Leave out the debug aids and write the release manifest (needs another `outDir`). */
  readonly release?: boolean;
  /** host:port of the simulator's dev bridge: the plugin talks to it instead of the unit. */
  readonly bridge?: string;
}

/** Builds the plugin; returns the folder it built into. */
export async function buildPlugin(options: BuildOptions = {}): Promise<string> {
  const outDir = resolve(options.outDir ?? PLUGIN_DIR);
  const release = options.release === true;
  if (release && options.bridge !== undefined) {
    throw new Error('a release build talks to the unit, never to the simulator');
  }
  if (release && outDir === PLUGIN_DIR) {
    throw new Error('a release build goes to another folder, not the committed plugin folder');
  }
  if (outDir !== PLUGIN_DIR) {
    for (const item of STATIC)
      cpSync(join(PLUGIN_DIR, item), join(outDir, item), { recursive: true });
  }
  if (release) {
    const manifest = JSON.parse(
      readFileSync(join(PLUGIN_DIR, 'manifest.json'), 'utf8'),
    ) as Manifest;
    const out = releaseManifest(manifest, pluginVersion());
    writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(out, null, 2)}\n`);
  }
  for (const item of GENERATED) rmSync(join(outDir, item), { recursive: true, force: true });
  const modules = new Set<string>();
  await bundle(outDir, modules);
  // The pages' browser code goes into the licence notices too (Preact).
  await writeUi(join(outDir, UI_FOLDER), modules);
  await writePi(join(outDir, PI_FOLDER), modules);
  const native = copyNativeModules(outDir);
  copyFonts(outDir);
  if (!release) await writeDebugImages(outDir);
  writeProfiles(outDir);
  cpSync(join(ROOT_DIR, 'LICENSE'), join(outDir, 'LICENSE'));
  writeFileSync(join(outDir, NOTICES_FILE), thirdPartyNotices(modules, native));
  if (options.bridge !== undefined) {
    const { host, port } = parseBridgeAddress(options.bridge);
    const file: DevBridgeFile = { address: `${host}:${String(port)}`, din: DIN_PORT };
    writeFileSync(join(outDir, 'bin', DEV_BRIDGE_FILE), `${JSON.stringify(file)}\n`);
  }
  return outDir;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, bridge: { type: 'boolean', default: false } },
  });
  const bridge = values.bridge ? (process.env[BRIDGE_ENV] ?? '1') : undefined;
  const dir = await buildPlugin({
    ...(values.out !== undefined && { outDir: values.out }),
    ...(bridge !== undefined && { bridge }),
  });
  console.log(`Built ${dir}`);
  if (bridge !== undefined) {
    const { host, port } = parseBridgeAddress(bridge);
    console.log(
      `Dev build: the plugin talks to the simulator at ${host}:${String(port)} (npm run sim).`,
    );
  }
}
