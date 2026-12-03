// Writes the plugin's icons into the .sdPlugin folder's imgs/: SVG action icons for the action
// list (20 x 20, white on transparent), the default key image (72 x 72), the category icon
// (28 x 28) and the plugin icon as PNG (256 and 512 px, the app wants PNG there).
//
// All artwork is our own: a guitar pick with a row of lights, no third-party marks. The output
// is committed; run `npm run plugin:icons` after changing a drawing here.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import type { ActionKind } from '../src/ids.ts';
import { PLUGIN_DIR } from './paths.ts';

const W = '#ffffff';
const AMBER = '#f2a93b';

const svg = (size: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 ${String(size)} ${String(size)}">${body}</svg>\n`;

/** A guitar pick in a box of side `s`, pointing down. */
const pick = (s: number, attrs: string): string => {
  const p = (x: number, y: number) => `${String((x * s) / 100)} ${String((y * s) / 100)}`;
  return `<path d="M${p(50, 8)}C${p(80, 8)} ${p(94, 20)} ${p(94, 38)}C${p(94, 62)} ${p(68, 84)} ${p(50, 94)}C${p(32, 84)} ${p(6, 62)} ${p(6, 38)}C${p(6, 20)} ${p(20, 8)} ${p(50, 8)}Z" ${attrs}/>`;
};

const LINE = `fill="none" stroke="${W}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`;

/** Action list icons, 20 x 20. */
export const ACTION_ICONS: Readonly<Record<ActionKind, string>> = {
  slot: [2.5, 10.5]
    .flatMap((x) => [2.5, 10.5].map((y) => [x, y] as const))
    .map(
      ([x, y], i) =>
        `<rect x="${String(x)}" y="${String(y)}" width="7" height="7" rx="1.5" ${i === 0 ? `fill="${W}"` : LINE}/>`,
    )
    .join(''),
  preset: `${pick(20, LINE)}<circle cx="10" cy="8.5" r="2" fill="${W}"/>`,
  'preset-step': `<path d="M10 2.5L15.5 8H4.5Z" fill="${W}"/><path d="M10 17.5L15.5 12H4.5Z" ${LINE}/>`,
  scene: `<rect x="2.5" y="5" width="15" height="12" rx="1.5" ${LINE}/><path d="M2.5 9H17.5M6 5L4 2.5M11 5L9 2.5M16 5L14 2.5" ${LINE}/>`,
  block: `<rect x="2.5" y="3.5" width="15" height="13" rx="2" ${LINE}/><circle cx="14" cy="7" r="1.8" fill="${W}"/><path d="M5.5 13H14.5" ${LINE}/>`,
  'block-channel': [3, 7.5, 12, 16.5]
    .map(
      (x, i) =>
        `<rect x="${String(x - 1.8)}" y="7" width="3.6" height="6" rx="1" ${i === 1 ? `fill="${W}"` : LINE}/>`,
    )
    .join(''),
  tuner: `<path d="M2.5 15A7.5 7.5 0 0 1 17.5 15" ${LINE}/><path d="M10 15L13.5 7" ${LINE}/><circle cx="10" cy="15" r="1.5" fill="${W}"/>`,
  tempo: `<path d="M7 2.5H13L16.5 17.5H3.5Z" ${LINE}/><path d="M10 13L14 5" ${LINE}/><path d="M5 14H15" ${LINE}/>`,
  looper: `<path d="M15.5 7A6.5 6.5 0 1 0 16.5 11" ${LINE}/><path d="M16.5 3V7.5H12" ${LINE}/>`,
  status: `<circle cx="10" cy="10" r="7.5" ${LINE}/><circle cx="10" cy="10" r="3" fill="${W}"/>`,
  open: `${pick(20, LINE)}<circle cx="6.8" cy="8" r="1.3" fill="${W}"/><circle cx="10" cy="8" r="1.3" fill="${W}"/><circle cx="13.2" cy="8" r="1.3" fill="${W}"/>`,
  page: `<rect x="2.5" y="3.5" width="11" height="13" rx="1.5" ${LINE}/><path d="M16.5 6.5V16.5" ${LINE}/><path d="M7 7.5L10.5 10L7 12.5Z" fill="${W}"/>`,
  midi: `<circle cx="10" cy="10" r="7.5" ${LINE}/><path d="M8.5 2.5V4.5H11.5V2.5" ${LINE}/>${[
    [5.5, 10],
    [6.8, 13.2],
    [10, 14.5],
    [13.2, 13.2],
    [14.5, 10],
  ]
    .map(([x, y]) => `<circle cx="${String(x)}" cy="${String(y)}" r="1.1" fill="${W}"/>`)
    .join('')}`,
  'test-image': `<rect x="2.5" y="2.5" width="15" height="15" rx="1.5" fill="none" stroke="${W}" stroke-width="1.5"/><rect x="5" y="5" width="5" height="5" fill="${W}"/><rect x="10" y="10" width="5" height="5" fill="${W}"/>`,
};

/** Key image shown until the plugin sets a title. */
const KEY = `<rect width="72" height="72" fill="#101317"/><g transform="translate(22 18)">${pick(28, `fill="none" stroke="#3a414b" stroke-width="3"`)}</g>`;

/** The plugin icon on a 256 canvas: a pick with three lights. */
function pluginIcon(size: number): string {
  const s = size / 256;
  const n = (v: number) => String(v * s);
  return svg(
    size,
    `<rect width="${n(256)}" height="${n(256)}" rx="${n(48)}" fill="#121519"/>` +
      `<g transform="translate(${n(40)} ${n(36)})">${pick(176 * s, `fill="#1e242b" stroke="${AMBER}" stroke-width="${n(10)}"`)}</g>` +
      [96, 128, 160]
        .map(
          (x, i) =>
            `<circle cx="${n(x)}" cy="${n(104)}" r="${n(11)}" fill="${i === 1 ? AMBER : '#e3e7ec'}"/>`,
        )
        .join(''),
  );
}

const CATEGORY = `${pick(28, `fill="none" stroke="${W}" stroke-width="2.2"`)}<circle cx="9" cy="11" r="1.8" fill="${W}"/><circle cx="14" cy="11" r="1.8" fill="${W}"/><circle cx="19" cy="11" r="1.8" fill="${W}"/>`;

async function png(source: string): Promise<Uint8Array> {
  const resvg = new Resvg(source, { font: { loadSystemFonts: false } });
  const image = resvg.render();
  const out = image.asPng();
  image.free();
  resvg.free();
  return Promise.resolve(out);
}

export async function writeIcons(dir = PLUGIN_DIR): Promise<void> {
  const imgs = join(dir, 'imgs');
  for (const sub of ['actions', 'keys', 'plugin']) mkdirSync(join(imgs, sub), { recursive: true });
  for (const [kind, body] of Object.entries(ACTION_ICONS)) {
    writeFileSync(join(imgs, 'actions', `${kind}.svg`), svg(20, body));
  }
  writeFileSync(join(imgs, 'keys', 'key.svg'), svg(72, KEY));
  writeFileSync(join(imgs, 'plugin', 'category.svg'), svg(28, CATEGORY));
  const require = createRequire(import.meta.url);
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  writeFileSync(join(imgs, 'plugin', 'icon.svg'), pluginIcon(256));
  writeFileSync(join(imgs, 'plugin', 'icon.png'), await png(pluginIcon(256)));
  writeFileSync(join(imgs, 'plugin', 'icon@2x.png'), await png(pluginIcon(512)));
}

if (import.meta.main) await writeIcons();
