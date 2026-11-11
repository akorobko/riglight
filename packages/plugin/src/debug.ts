// Test Images, a debug action for reviewing the renderer on a real deck (M3 gate): the pages of
// the contact sheet (renders/contact-sheet.png) key by key, on any Stream Deck model. First the
// mockup page for that model's layout (if the sheet has one), then every golden case, as many
// to a page as the deck has keys. A tap shows the next page; holding a key (450 ms) switches
// between the SVG the plugin normally sends and the PNG resvg draws from the same SVG (the
// goldens' renderer), so the Stream Deck app's own SVG renderer can be compared with the
// goldens. The build writes the PNGs into the plugin folder's debug/.
//
// SDK-free: the plugin feeds it key positions, presses and releases, and sets the images it
// returns.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderKey, svgDataUrl, type KeyView } from '@riglight/render';
// The cases and pages of the contact sheet live with the renderer's tests.
import { CASES } from '../../render/test/cases.ts';
import { DECK_PAGES } from '../../render/test/pages.ts';

export type DebugMode = 'svg' | 'png';

/** A key a debug page shows, with the stem of its PNG in debug/. */
export interface DebugItem {
  readonly id: string;
  readonly view: KeyView;
}

export interface DebugPage {
  readonly title: string;
  readonly items: readonly (DebugItem | undefined)[];
}

/** A deck as the Stream Deck app describes it. */
export interface DeckGeometry {
  readonly columns: number;
  readonly rows: number;
  /** Key size in px on the device: 72, 96 (XL) or 120 (Stream Deck +). */
  readonly keySize: number;
}

/** Hold this long for the SVG/PNG switch; a shorter press is a tap. */
export const LONG_PRESS_MS = 450;

/** Every key the debug pages can show: the golden cases, then the mockup pages' keys. */
export const DEBUG_ITEMS: readonly DebugItem[] = [
  ...CASES.map((c) => ({ id: `case-${c.name}`, view: c.view })),
  ...DECK_PAGES.flatMap((p, pi) =>
    p.keys.flatMap((view, i) =>
      view === undefined ? [] : [{ id: `page${String(pi + 1)}-${String(i)}`, view }],
    ),
  ),
];

const byId = new Map(DEBUG_ITEMS.map((item) => [item.id, item]));

/** Size classes the PNGs are drawn for: compact type (keys under 90 px) or regular. */
export const PNG_CLASSES = [72, 96] as const;

/** The PNG class of a key size. */
export const pngClass = (keySize: number): (typeof PNG_CLASSES)[number] => (keySize < 90 ? 72 : 96);

/** File name of a key's PNG in debug/: 144 px, laid out for its size class. */
export const pngName = (id: string, keySize: number): string =>
  `${id}@${String(pngClass(keySize))}.png`;

/** The debug pages for a deck: its model's mockup page first, then the cases. */
export function debugPages(deck: DeckGeometry): DebugPage[] {
  const perPage = Math.max(1, deck.columns * deck.rows);
  const pages: DebugPage[] = [];
  DECK_PAGES.forEach((p, pi) => {
    if (p.columns !== deck.columns || p.keys.length > perPage) return;
    pages.push({
      title: p.title,
      items: p.keys.map((view, i) =>
        view === undefined ? undefined : byId.get(`page${String(pi + 1)}-${String(i)}`),
      ),
    });
  });
  const cases = DEBUG_ITEMS.filter((item) => item.id.startsWith('case-'));
  for (let i = 0; i < cases.length; i += perPage) {
    const items = cases.slice(i, i + perPage);
    pages.push({
      title: `Golden cases ${String(i + 1)}-${String(i + items.length)} of ${String(cases.length)}`,
      items,
    });
  }
  return pages;
}

/** Key size on the device from the SDK's device type: the XL 96, the + 120, others 72. */
export function keySizeOf(deviceType: number): number {
  // DeviceType in the SDK: 2 = Stream Deck XL, 7 = Stream Deck +.
  if (deviceType === 2) return 96;
  if (deviceType === 7) return 120;
  return 72;
}

interface DeviceState {
  readonly deck: DeckGeometry;
  readonly pages: readonly DebugPage[];
  page: number;
  mode: DebugMode;
  /** When the key held now went down, by key id. */
  readonly downAt: Map<string, number>;
}

/** What a press or release changed: redraw every key of that device. */
export interface DebugChange {
  readonly device: string;
  readonly message: string;
}

/**
 * The Test Images state of every device: which page and mode it shows. Keys are placed by
 * their column and row; every key of a device shares its page and mode.
 */
export class TestImages {
  private readonly devices = new Map<string, DeviceState>();
  private readonly png = new Map<string, string | undefined>();
  private readonly dir: string;

  /** `dir`: the plugin folder's debug/, where the build wrote the PNGs. */
  constructor(dir: string) {
    this.dir = dir;
  }

  /** Registers a device (again when its geometry changes). */
  device(id: string, deck: DeckGeometry): void {
    const known = this.devices.get(id);
    if (
      known?.deck.columns === deck.columns &&
      known.deck.rows === deck.rows &&
      known.deck.keySize === deck.keySize
    )
      return;
    this.devices.set(id, {
      deck,
      pages: debugPages(deck),
      page: 0,
      mode: 'svg',
      downAt: new Map(),
    });
  }

  /** The image for the key at (column, row): a data URL, or undefined for a blank key. */
  image(device: string, column: number, row: number): string | undefined {
    const d = this.devices.get(device);
    if (!d || column >= d.deck.columns || row >= d.deck.rows) return undefined;
    const item = d.pages[d.page]?.items[row * d.deck.columns + column];
    if (!item) return undefined;
    if (d.mode === 'svg') return svgDataUrl(renderKey(item.view, undefined, 144, d.deck.keySize));
    return this.pngUrl(pngName(item.id, d.deck.keySize));
  }

  press(device: string, key: string, at: number): void {
    this.devices.get(device)?.downAt.set(key, at);
  }

  /** A release ends a tap (next page) or a hold (switch SVG and PNG). */
  release(device: string, key: string, at: number): DebugChange | undefined {
    const d = this.devices.get(device);
    const down = d?.downAt.get(key);
    if (!d || down === undefined) return undefined;
    d.downAt.delete(key);
    if (at - down >= LONG_PRESS_MS) d.mode = d.mode === 'svg' ? 'png' : 'svg';
    else d.page = (d.page + 1) % Math.max(1, d.pages.length);
    const title = d.pages[d.page]?.title ?? '';
    return {
      device,
      message: `test images: page ${String(d.page + 1)}/${String(d.pages.length)} (${title}), ${d.mode}`,
    };
  }

  /** Page and mode a device shows now (for tests and logs). */
  state(device: string): { page: number; pages: number; mode: DebugMode } | undefined {
    const d = this.devices.get(device);
    return d && { page: d.page, pages: d.pages.length, mode: d.mode };
  }

  private pngUrl(name: string): string | undefined {
    if (!this.png.has(name)) {
      try {
        this.png.set(
          name,
          `data:image/png;base64,${readFileSync(join(this.dir, name)).toString('base64')}`,
        );
      } catch {
        this.png.set(name, undefined);
      }
    }
    return this.png.get(name);
  }
}
