// Layouts made in the layout builder: how the global settings keep them, how the deck follows
// them, and the preview the Control Center draws from a draft.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  readGlobalSettings,
  toJson,
  type GlobalSettings,
  type JsonObject,
} from '../src/settings.ts';
import { layoutFor, readLayout, tidyLayout, type Layout } from '../src/layout.ts';
import { readSpec, type KeySpec } from '../src/specs.ts';
import { harness, MINI, XL } from './harness.ts';

const withLayout = (layout: Layout): GlobalSettings => ({
  ...DEFAULT_SETTINGS,
  layouts: { [`${String(layout.columns)}x${String(layout.rows)}`]: layout },
});

/** A Mini layout: one page of scenes 1 to 5 and the page key. */
const MINI_SCENES: Layout = {
  columns: 3,
  rows: 2,
  pages: [
    {
      name: 'Scenes',
      keys: [1, 2, 3, 4, 5].map((n): KeySpec => ({ type: 'scene', n })).concat({ type: 'page' }),
    },
  ],
};

describe('stored layouts', () => {
  it('round-trip through the global settings', () => {
    const settings = withLayout(MINI_SCENES);
    const read = readGlobalSettings(toJson(settings));
    expect(read.problems).toEqual([]);
    expect(read.changed).toBe(false);
    expect(read.settings.layouts['3x2']).toEqual(MINI_SCENES);
  });

  it('keeps the page key bottom right, numbers bank slots, and empties keys that are not keys', () => {
    const problems: string[] = [];
    const layout = readLayout(
      {
        pages: [
          {
            name: '  A very long page name indeed  ',
            keys: [
              { type: 'slot', row: 'presets', n: 7 },
              { type: 'detail', control: 'back' },
              { type: 'slot', row: 'presets', n: 2 },
              { type: 'page', to: 9 },
              { type: 'scene', n: 3 },
              { type: 'tuner' },
            ],
          },
        ],
      },
      3,
      2,
      problems,
      'layouts.3x2',
    );
    expect(problems).toEqual(['layouts.3x2.pages.0.keys.1: not a key']);
    expect(layout?.pages[0]?.name).toBe('A very long page nam');
    expect(layout?.pages[0]?.keys).toEqual([
      { type: 'slot', row: 'presets', n: 0 },
      { type: 'empty' },
      { type: 'slot', row: 'presets', n: 1 },
      // To a page that does not exist: the next page.
      { type: 'page' },
      { type: 'scene', n: 3 },
      // The bottom-right key is always the page key.
      { type: 'page' },
    ]);
  });

  it('keeps a key’s own name and colour, and drops ones that are not usable', () => {
    expect(
      readSpec({ type: 'block', block: { chain: 2 }, label: ' Cut ', color: '#FF5A4F' }),
    ).toEqual({ type: 'block', block: { chain: 2 }, label: 'Cut', color: '#ff5a4f' });
    expect(readSpec({ type: 'scene', n: 1, label: '   ', color: 'red' })).toEqual({
      type: 'scene',
      n: 1,
    });
    expect(readSpec({ type: 'preset', label: 'A very long name for a key' })).toEqual({
      type: 'preset',
      label: 'A very long name',
    });
    // Other keys have no name of their own.
    expect(readSpec({ type: 'tuner', label: 'Tune' })).toEqual({ type: 'tuner' });
  });

  it('refuses sizes that are not decks and pages that are missing', () => {
    const read = readGlobalSettings({
      ...toJson(DEFAULT_SETTINGS),
      layouts: { huge: { pages: [] }, '3x2': { pages: [] } },
    });
    expect(read.settings.layouts).toEqual({});
    expect(read.problems).toEqual(['layouts.huge: not a deck size', 'layouts.3x2: expected pages']);
  });

  it('leaves every built-in layout as it is', () => {
    for (const [c, r] of [
      [8, 4],
      [5, 3],
      [4, 2],
      [3, 2],
    ] as const) {
      expect(tidyLayout(layoutFor(c, r))).toEqual(layoutFor(c, r));
    }
  });
});

describe('the deck with a layout from the builder', () => {
  it('shows it on decks of that size, and the built-in one on the others', () => {
    const h = harness({ settings: withLayout(MINI_SCENES) });
    h.fill('mini', MINI);
    h.fill('xl', XL);
    h.live();
    expect(h.at('mini', 0, 0)).toMatchObject({ kind: 'scene', n: 1 });
    expect(h.at('mini', 1, 1)).toMatchObject({ kind: 'scene', n: 5 });
    expect(h.at('mini', 2, 1)).toMatchObject({ kind: 'page' });
    expect(h.at('xl', 0, 0)).toMatchObject({ kind: 'scene', n: 1 });
    expect(h.at('xl', 0, 2)).toMatchObject({ kind: 'status' });
  });

  it('follows a saved layout at once, back on its first page', () => {
    const h = harness();
    h.fill('mini', MINI);
    h.live();
    h.tap(h.key('mini', 2, 1)); // to Blocks
    expect(h.deck.pageOf('mini').name).toBe('Blocks');
    h.deck.configure(withLayout(MINI_SCENES));
    h.run(200);
    expect(h.deck.pageOf('mini')).toMatchObject({ page: 0, name: 'Scenes' });
    expect(h.at('mini', 0, 0)).toMatchObject({ kind: 'scene', n: 1 });
  });

  it('draws a preview of a draft page, banks at their start', () => {
    const h = harness();
    h.live();
    h.run(500);
    const images = h.deck.preview(layoutFor(8, 4), 0, 96);
    expect(images).toHaveLength(32);
    const views = images.map((i) =>
      i.startsWith('{') ? (JSON.parse(i) as JsonObject) : undefined,
    );
    // Block 7 and the blocks bank key: the demo preset has six blocks.
    expect(views[14]).toBeUndefined();
    expect(views[0]).toMatchObject({ kind: 'scene', n: 1, name: 'Clean' });
    expect(views[9]).toMatchObject({ kind: 'block', label: 'Amp 1' });
    expect(views[24]).toMatchObject({ kind: 'preset', number: 0 });
    expect(views[31]).toMatchObject({ kind: 'page', index: 1, count: 3 });
  });
});
