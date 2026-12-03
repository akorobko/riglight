// Layout edits in the draft: each takes a layout and returns a new one. The plugin tidies what
// it gets (the page key stays bottom right, bank slots are numbered in reading order), so these
// only move keys and pages around.

import type { GlobalSettings, KeySpec, Layout, Page } from '@riglight/deck';

export const EMPTY_KEY: KeySpec = { type: 'empty' };
export const MAX_PAGES = 12;

export const gridKey = (columns: number, rows: number): string =>
  `${String(columns)}x${String(rows)}`;

/** The draft's layout for a deck size, or the built-in one. */
export function layoutIn(
  draft: GlobalSettings,
  builtIn: Readonly<Record<string, Layout>>,
  key: string,
): Layout | undefined {
  return draft.layouts[key] ?? builtIn[key];
}

/** The draft with a deck size's layout; the built-in layout again leaves the settings. */
export function withLayout(
  draft: GlobalSettings,
  key: string,
  layout: Layout | undefined,
  builtIn: Layout | undefined,
): GlobalSettings {
  const others = Object.entries(draft.layouts).filter(([k]) => k !== key);
  const same = layout === undefined || JSON.stringify(layout) === JSON.stringify(builtIn);
  const layouts = Object.fromEntries(same ? others : [...others, [key, layout]]);
  return { ...draft, layouts };
}

const withPage = (layout: Layout, index: number, change: (p: Page) => Page): Layout => ({
  ...layout,
  pages: layout.pages.map((p, i) => (i === index ? change(p) : p)),
});

/** The bottom-right key: the page key, which stays put. */
export const isPageKeySlot = (layout: Layout, key: number): boolean =>
  key === layout.columns * layout.rows - 1;

export function setKey(layout: Layout, page: number, key: number, spec: KeySpec): Layout {
  if (isPageKeySlot(layout, key)) return layout;
  return withPage(layout, page, (p) => ({
    ...p,
    keys: p.keys.map((k, i) => (i === key ? spec : k)),
  }));
}

export function swapKeys(layout: Layout, page: number, a: number, b: number): Layout {
  if (a === b || isPageKeySlot(layout, a) || isPageKeySlot(layout, b)) return layout;
  return withPage(layout, page, (p) => {
    const keys = [...p.keys];
    const ka = keys[a] ?? EMPTY_KEY;
    keys[a] = keys[b] ?? EMPTY_KEY;
    keys[b] = ka;
    return { ...p, keys };
  });
}

export const renamePage = (layout: Layout, page: number, name: string): Layout =>
  withPage(layout, page, (p) => ({ ...p, name }));

/** A new page at the end: empty, with its page key. */
export function addPage(layout: Layout, name: string): Layout {
  if (layout.pages.length >= MAX_PAGES) return layout;
  const size = layout.columns * layout.rows;
  const keys = Array.from({ length: size }, (_, i): KeySpec =>
    i === size - 1 ? { type: 'page' } : EMPTY_KEY,
  );
  return { ...layout, pages: [...layout.pages, { name, keys }] };
}

/** Page keys that go to a page by number, and the Home page, follow it. */
function renumber(layout: Layout, map: (to: number) => number | undefined): Layout {
  const home = map(layout.home ?? 0) ?? 0;
  return {
    columns: layout.columns,
    rows: layout.rows,
    ...(home > 0 ? { home } : {}),
    pages: layout.pages.map((p) => ({
      ...p,
      keys: p.keys.map((k): KeySpec => {
        if (k.type !== 'page' || typeof k.to !== 'number') return k;
        const to = map(k.to);
        return to === undefined ? { type: 'page' } : { type: 'page', to };
      }),
    })),
  };
}

/** Makes a page the Home page. */
export function setHome(layout: Layout, page: number): Layout {
  const rest = { columns: layout.columns, rows: layout.rows, pages: layout.pages };
  return page > 0 && page < layout.pages.length ? { ...rest, home: page } : rest;
}

/** Empties every key of a page but the page key. */
export const clearPage = (layout: Layout, page: number): Layout =>
  withPage(layout, page, (p) => ({
    ...p,
    keys: p.keys.map((k, i) => (isPageKeySlot(layout, i) ? k : EMPTY_KEY)),
  }));

export function movePage(layout: Layout, from: number, to: number): Layout {
  if (to < 0 || to >= layout.pages.length || from === to) return layout;
  const pages = [...layout.pages];
  const [moved] = pages.splice(from, 1);
  if (!moved) return layout;
  pages.splice(to, 0, moved);
  return renumber({ ...layout, pages }, (n) => {
    if (n === from) return to;
    if (from < to && n > from && n <= to) return n - 1;
    if (to < from && n >= to && n < from) return n + 1;
    return n;
  });
}

export function removePage(layout: Layout, page: number): Layout {
  if (layout.pages.length <= 1) return layout;
  return renumber({ ...layout, pages: layout.pages.filter((_, i) => i !== page) }, (n) =>
    n === page ? undefined : n > page ? n - 1 : n,
  );
}
