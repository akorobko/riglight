// Test Images: pages per deck model, tap for the next page, hold for SVG vs PNG.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DEBUG_ITEMS,
  debugPages,
  keySizeOf,
  LONG_PRESS_MS,
  pngName,
  TestImages,
} from '../src/debug.ts';

const XL = { columns: 8, rows: 4, keySize: 96 };
const MK2 = { columns: 5, rows: 3, keySize: 72 };
const MINI = { columns: 3, rows: 2, keySize: 72 };
const PLUS = { columns: 4, rows: 2, keySize: 120 };

describe('debug pages', () => {
  it.each([
    ['XL', XL],
    ['15 keys', MK2],
    ['6 keys', MINI],
    ['+', PLUS],
  ] as const)("start with the %s deck's mockup page, if any, then hold every case", (_, deck) => {
    const pages = debugPages(deck);
    const keys = deck.columns * deck.rows;
    for (const p of pages) expect(p.items.length).toBeLessThanOrEqual(keys);
    const cases = pages.flatMap((p) => p.items).filter((i) => i?.id.startsWith('case-'));
    expect(cases).toHaveLength(DEBUG_ITEMS.filter((i) => i.id.startsWith('case-')).length);
    const mockup = pages[0]?.title.includes('mockup') ?? false;
    expect(mockup).toBe(deck !== PLUS);
  });

  it('item ids are unique, so every PNG has its own file', () => {
    expect(new Set(DEBUG_ITEMS.map((i) => i.id)).size).toBe(DEBUG_ITEMS.length);
    expect(pngName('case-x', 72)).toBe('case-x@72.png');
    expect(pngName('case-x', 120)).toBe('case-x@96.png');
  });

  it('sizes keys by device type', () => {
    expect(keySizeOf(2)).toBe(96);
    expect(keySizeOf(7)).toBe(120);
    expect(keySizeOf(0)).toBe(72);
    expect(keySizeOf(9)).toBe(72);
  });
});

describe('TestImages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'riglight-debug-'));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('shows SVG first, a tap turns the page, a hold switches to the PNG', () => {
    const t = new TestImages(dir);
    t.device('d', MINI);
    const first = t.image('d', 0, 0);
    expect(first?.startsWith('data:image/svg+xml')).toBe(true);
    expect(t.state('d')).toMatchObject({ page: 0, mode: 'svg' });

    t.press('d', 'k', 1000);
    expect(t.release('d', 'k', 1100)?.message).toMatch(/page 2\//);
    expect(t.image('d', 0, 0)).not.toBe(first);

    const item = debugPages(MINI)[1]?.items[0];
    if (item) writeFileSync(join(dir, pngName(item.id, 72)), Buffer.from([1, 2, 3]));
    t.press('d', 'k', 2000);
    t.release('d', 'k', 2000 + LONG_PRESS_MS);
    expect(t.state('d')).toMatchObject({ page: 1, mode: 'png' });
    expect(t.image('d', 0, 0)).toBe('data:image/png;base64,AQID');
    // No PNG on disk: a blank key rather than an error.
    expect(t.image('d', 1, 0)).toBeUndefined();
  });

  it('wraps after the last page and ignores a release without a press', () => {
    const t = new TestImages(dir);
    t.device('d', XL);
    const pages = t.state('d')?.pages ?? 0;
    for (let i = 0; i < pages; i++) {
      t.press('d', 'k', i * 10);
      t.release('d', 'k', i * 10 + 5);
    }
    expect(t.state('d')?.page).toBe(0);
    expect(t.release('d', 'other', 0)).toBeUndefined();
    expect(t.image('unknown', 0, 0)).toBeUndefined();
  });

  it('places keys by row and column on the deck', () => {
    const t = new TestImages(dir);
    t.device('d', XL);
    // Past the last key of a page: blank.
    expect(t.image('d', 9, 0)).toBeUndefined();
    expect(t.image('d', 7, 3)).toBeDefined();
  });
});
