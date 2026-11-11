// Copies the native MIDI addon into the plugin folder (docs/design/02-architecture.md, "MIDI
// access"). The addon can't go into the Rollup bundle: it is a .node binary that Node loads from
// disk. So the bundle keeps `@julusian/midi` as an import, and this writes the packages that
// import needs at run time into bin/node_modules/, where Node finds them next to bin/plugin.js.
//
// @julusian/midi carries prebuilt Node-API binaries for every platform in its npm package, so
// `npm ci` on Linux already has the macOS and Windows ones: one plugin file packed on Linux
// works on both. Only the platforms the plugin supports are copied.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** The import the bundle leaves to Node. */
export const NATIVE_MODULE = '@julusian/midi';

/** Prebuilds copied into the plugin: the Stream Deck app runs on macOS and Windows. */
export const PREBUILD_PLATFORMS: readonly string[] = [
  'darwin-arm64',
  'darwin-x64',
  'win32-x64',
  'win32-arm64',
];

/** Packages the addon's JavaScript loads at run time, besides itself. */
const RUNTIME_DEPENDENCIES = ['pkg-prebuilds', 'tslib'] as const;

const require = createRequire(join(import.meta.dirname, '../../midi-native/package.json'));

/** The folder of an installed package, as the midi-native workspace resolves it. */
function packageDir(name: string, from = require): string {
  return dirname(from.resolve(`${name}/package.json`));
}

/** Copies one package's run-time files; returns its folder in node_modules. */
function copyPackage(src: string, nodeModules: string, name: string, skip: RegExp): string {
  const dest = join(nodeModules, name);
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    if (skip.test(entry)) continue;
    cpSync(join(src, entry), join(dest, entry), {
      recursive: true,
      filter: (path) => !/\.(map|d\.ts|ts|cpp|h)$/.test(path),
    });
  }
  return dest;
}

/**
 * Writes the addon and its run-time dependencies into `<pluginDir>/bin/node_modules/`. Returns
 * the package folders copied (for the licence notices).
 */
export function copyNativeModules(pluginDir: string): string[] {
  const nodeModules = join(pluginDir, 'bin', 'node_modules');
  const midi = packageDir(NATIVE_MODULE);
  const midiRequire = createRequire(join(midi, 'package.json'));

  // The addon: its JavaScript, the loader files at its root, and the supported prebuilds.
  const dest = copyPackage(
    midi,
    nodeModules,
    NATIVE_MODULE,
    /^(prebuilds|src-cpp|vendor|binding\.gyp|README\.md|CHANGELOG\.md)$/,
  );
  for (const platform of PREBUILD_PLATFORMS) {
    const prebuild = join(midi, 'prebuilds', `midi-${platform}`);
    if (!existsSync(prebuild)) throw new Error(`${NATIVE_MODULE} has no prebuild for ${platform}`);
    cpSync(prebuild, join(dest, 'prebuilds', `midi-${platform}`), { recursive: true });
  }

  const copied = [midi];
  for (const name of RUNTIME_DEPENDENCIES) {
    const src = packageDir(name, midiRequire);
    copyPackage(src, nodeModules, name, /^(bin|README\.md|CHANGELOG\.md)$/);
    copied.push(src);
  }
  return copied;
}

/** The addon's version, for logs. */
export function nativeVersion(): string {
  const pkg = JSON.parse(readFileSync(join(packageDir(NATIVE_MODULE), 'package.json'), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}
