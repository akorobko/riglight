// Draws every page of every model's layout as the runtime fills it against the simulator's demo
// rig: renders/layouts.png, for reviewing the layouts without a deck. The Blocks pages show the
// 21-block preset ("Big Rig"), so the banks show; the last picture of each model is the block
// detail overlay for Amp 1.
//
//   npm run deck:layouts

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KeyView } from '@riglight/render';
import { contactSheet, type DeckPage } from '../../render/test/contact-sheet.ts';
import { initRaster, rasterize } from '../../render/test/raster.ts';
import { layoutFor, type DeckGeometry } from '../src/index.ts';
import { harness, MINI, MK2, NEO, XL } from './harness.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const LAYOUT_SHEET = join(ROOT, 'renders/layouts.png');

const MODELS: readonly [string, DeckGeometry][] = [
  ['Stream Deck XL', XL],
  ['15 keys', MK2],
  ['Neo and + (8 keys)', NEO],
  ['Mini (6 keys)', MINI],
];

function pagesOf(model: string, deck: DeckGeometry): DeckPage[] {
  const h = harness();
  h.fill('d', deck);
  h.live();
  h.run(1000); // stored preset names
  const ids = Array.from({ length: deck.columns * deck.rows }, (_, i) =>
    h.key('d', i % deck.columns, Math.floor(i / deck.columns)),
  );
  const views = (): (KeyView | undefined)[] => ids.map((id) => h.deck.viewOf(id));
  const pageKey = ids.at(-1) ?? '';
  const out: DeckPage[] = [];
  const layout = layoutFor(deck.columns, deck.rows);
  layout.pages.forEach((page, i) => {
    if (page.name === 'Blocks') {
      h.unit.front.loadPreset(3);
      h.run(1000);
    }
    out.push({
      title: `${model}: page ${String(i + 1)}, ${page.name}${page.name === 'Blocks' ? ' (a 21-block preset)' : ''}`,
      columns: deck.columns,
      keySize: deck.keySize,
      keys: views(),
    });
    if (page.name === 'Blocks') {
      const amp = ids.find(
        (id) => (h.deck.viewOf(id) as { label?: string } | undefined)?.label === 'Amp 1',
      );
      if (amp !== undefined) {
        h.hold(amp, 500);
        out.push({
          title: `${model}: block detail overlay (hold a block key)`,
          columns: deck.columns,
          keySize: deck.keySize,
          keys: views(),
        });
        h.tap(pageKey); // Back
      }
      h.unit.front.loadPreset(0);
      h.run(1000);
    }
    h.tap(pageKey);
  });
  return out;
}

if (import.meta.main) {
  await initRaster();
  const pages = MODELS.flatMap(([model, deck]) => pagesOf(model, deck));
  mkdirSync(dirname(LAYOUT_SHEET), { recursive: true });
  const sheet = rasterize(
    contactSheet([], pages, {
      title: 'Riglight layouts',
      subtitle:
        'Every page of each model, filled by the deck runtime against the simulator. Keys at the size the model shows them.',
    }),
  );
  writeFileSync(LAYOUT_SHEET, sheet.png);
  console.log(
    `${String(pages.length)} pages; ${String(sheet.width)}x${String(sheet.height)} at ${relative(ROOT, LAYOUT_SHEET)}`,
  );
}
