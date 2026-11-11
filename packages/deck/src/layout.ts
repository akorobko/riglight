// Layouts: what the Riglight Slots of a deck show, page by page (docs/design/03-ux.md). The
// bundled profile of each model puts a Slot on every key; each Slot asks the layout what it is,
// by its coordinates, on the page its device shows now. Pages and banks change instantly,
// without switching profiles, and each device keeps its own page and banks.
//
// Every model gets its own pages, from the M3 mockups (renders/contact-sheet.png): the
// Stream Deck XL (8 x 4), the 15-key models (5 x 3), the Neo and the + (4 x 2), the Mini and
// the 6-key module (3 x 2). Any other grid (the mobile app, a virtual deck) gets pages built
// for its size. Rules on every page:
// - the page key is the bottom-right key, so it is in the same place on every page;
// - a bank row's keys are numbered 0 to n - 1 and the row's bank key comes after them;
// - a Preset Blocks page fills its keys with the loaded preset's blocks in chain order
//   (chain.ts). When all of them fit, the bank key shows one more block instead.

import { EMPTY, type BankRow, type KeySpec } from './specs.ts';

export interface Page {
  readonly name: string;
  /** Row by row, `columns * rows` of them. */
  readonly keys: readonly KeySpec[];
}

export interface Layout {
  readonly columns: number;
  readonly rows: number;
  readonly pages: readonly Page[];
}

export interface Coordinates {
  readonly column: number;
  readonly row: number;
}

/** The spec of the key at some coordinates of a page; empty outside the grid. */
export function keyAt(layout: Layout, page: number, at: Coordinates | undefined): KeySpec {
  if (!at || at.column >= layout.columns || at.row >= layout.rows) return EMPTY;
  return layout.pages[page]?.keys[at.row * layout.columns + at.column] ?? EMPTY;
}

/** How many slots of a row a page has: the bank size. */
export function bankSize(page: Page | undefined, row: BankRow): number {
  return page?.keys.filter((k) => k.type === 'slot' && k.row === row).length ?? 0;
}

/** True when the page has a bank key for the row. */
export const hasBankKey = (page: Page | undefined, row: BankRow): boolean =>
  page?.keys.some((k) => k.type === 'bank' && k.row === row) === true;

// --- building pages -----------------------------------------------------------------------

const slots = (row: BankRow, count: number, from = 0): KeySpec[] =>
  Array.from({ length: count }, (_, i) => ({ type: 'slot', row, n: from + i }) as const);

const scenes = (from: number, to: number): KeySpec[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ type: 'scene', n: from + i }) as const);

const DOWN: KeySpec = { type: 'presetStep', direction: 'down' };
const UP: KeySpec = { type: 'presetStep', direction: 'up' };
const CURRENT: KeySpec = { type: 'preset' };
const TUNER: KeySpec = { type: 'tuner' };
const TEMPO: KeySpec = { type: 'tempo' };
const STATUS: KeySpec = { type: 'status' };
const PAGE: KeySpec = { type: 'page' };
const bank = (row: BankRow): KeySpec => ({ type: 'bank', row });
const looper = (button: 'record' | 'play' | 'undo'): KeySpec => ({ type: 'looper', button });

/** Pads a page's keys to the grid with empty keys before the page key. */
function page(name: string, size: number, keys: readonly KeySpec[]): Page {
  const body = keys.slice(0, size - 1);
  const fill = Array.from({ length: size - 1 - body.length }, () => EMPTY);
  return { name, keys: [...body, ...fill, PAGE] };
}

/** A page whose keys are all one bank row, then its bank key and the page key. */
const bankPage = (name: string, size: number, row: BankRow, before: KeySpec[] = []): Page =>
  page(name, size, [...before, ...slots(row, size - 2 - before.length), bank(row)]);

// Stream Deck XL, 8 x 4, 96 px keys.
const XL: Layout = {
  columns: 8,
  rows: 4,
  pages: [
    page('Perform', 32, [
      ...scenes(1, 8),
      ...slots('blocks', 7),
      bank('blocks'),
      STATUS,
      CURRENT,
      DOWN,
      UP,
      TUNER,
      TEMPO,
      looper('record'),
      looper('play'),
      ...slots('presets', 6),
      bank('presets'),
    ]),
    page('Blocks', 32, [
      DOWN,
      CURRENT,
      UP,
      TUNER,
      TEMPO,
      STATUS,
      looper('record'),
      looper('play'),
      ...slots('blocks', 22),
      bank('blocks'),
    ]),
    bankPage('Presets', 32, 'presets'),
  ],
};

// 15 keys (Stream Deck MK.2, the original and the 15-key module), 5 x 3, 72 px keys.
const FIFTEEN: Layout = {
  columns: 5,
  rows: 3,
  pages: [
    page('Perform', 15, [DOWN, CURRENT, UP, TUNER, TEMPO, ...slots('blocks', 5), ...scenes(1, 4)]),
    bankPage('Blocks', 15, 'blocks', [CURRENT]),
    page('Scenes', 15, [...scenes(1, 8), STATUS, looper('record'), looper('play'), looper('undo')]),
    bankPage('Presets', 15, 'presets'),
  ],
};

// 8 keys (Stream Deck Neo and +), 4 x 2.
const EIGHT: Layout = {
  columns: 4,
  rows: 2,
  pages: [
    page('Perform', 8, [DOWN, CURRENT, UP, TEMPO, ...scenes(1, 2), TUNER]),
    bankPage('Blocks', 8, 'blocks'),
    bankPage('Scenes', 8, 'scenes'),
    bankPage('Presets', 8, 'presets'),
  ],
};

// 6 keys (Stream Deck Mini and the 6-key module), 3 x 2, 72 px keys.
const SIX: Layout = {
  columns: 3,
  rows: 2,
  pages: [
    page('Perform', 6, [DOWN, CURRENT, UP, TUNER, TEMPO]),
    bankPage('Blocks', 6, 'blocks'),
    bankPage('Scenes', 6, 'scenes'),
    bankPage('Presets', 6, 'presets'),
  ],
};

/** The hand-made layouts, by grid. */
export const LAYOUTS: readonly Layout[] = [XL, FIFTEEN, EIGHT, SIX];

/**
 * Pages for a grid without a layout of its own: Perform (preset keys, tuner, tempo, scenes),
 * then Blocks, Scenes and Presets as banks. Grids under 3 keys get a single page without
 * banks.
 */
export function generatedLayout(columns: number, rows: number): Layout {
  const size = columns * rows;
  if (size < 3) {
    return { columns, rows, pages: [{ name: 'Perform', keys: [CURRENT, UP].slice(0, size) }] };
  }
  return {
    columns,
    rows,
    pages: [
      page('Perform', size, [DOWN, CURRENT, UP, TUNER, TEMPO, STATUS, ...scenes(1, 8)]),
      bankPage('Blocks', size, 'blocks'),
      bankPage('Scenes', size, 'scenes'),
      bankPage('Presets', size, 'presets'),
    ],
  };
}

/** The layout for a deck of this size. */
export function layoutFor(columns: number, rows: number): Layout {
  return (
    LAYOUTS.find((l) => l.columns === columns && l.rows === rows) ??
    generatedLayout(Math.max(1, columns), Math.max(1, rows))
  );
}
