// Navigation keys: Bank moves a row of keys by a bank (presets "8–15 of 1024", in the
// preset bank page), Page switches the deck page. The arrow dims at the end.

import { triangle } from '../icons.ts';
import type { KeyState } from '../parts.ts';
import { text } from '../text.ts';
import type { Theme } from '../theme.ts';
import { caption, CENTER, chrome, functionLook, holdStrip, title, word } from './function.ts';

export interface BankKey extends KeyState {
  readonly kind: 'bank';
  readonly direction: 'prev' | 'next';
  /** Which row it moves, e.g. "PRESETS". */
  readonly row: string;
  /** First and last number shown now, as the row counts them, and how many there are. */
  readonly first: number;
  readonly last: number;
  readonly total: number;
  /** No further bank in this direction. */
  readonly atEnd?: boolean | undefined;
  /** What a long press does, shown in the hold strip; undefined: no strip. */
  readonly hold?: string | undefined;
}

export interface PageKey extends KeyState {
  readonly kind: 'page';
  readonly direction?: 'prev' | 'next' | undefined;
  /** Name of the page it goes to. */
  readonly name: string;
  /** Current page (1-based) and page count. */
  readonly index: number;
  readonly count: number;
  /** Replaces the "PAGE 1 / 3" title, e.g. on the overlay's Back key. */
  readonly title?: string | undefined;
  /** What a long press does, shown in the hold strip; undefined: no strip. */
  readonly hold?: string | undefined;
}

const EN_DASH = '–';

export function renderBank(theme: Theme, k: BankKey): string {
  const l = functionLook(theme, k);
  const c = chrome(theme, l, '', k);
  const arrow = k.atEnd === true ? theme.line : l.text;
  const range = `${String(k.first)}${EN_DASH}${String(k.last)}`;
  if (k.hold !== undefined) {
    return (
      c.under +
      title(theme, `${k.row.toUpperCase()} · ${String(k.total)}`, l, 24) +
      triangle(CENTER, 50, 26, k.direction === 'next' ? 'right' : 'left', arrow) +
      word(theme, range, l, 92, [theme.type.medium + 2, theme.type.medium]) +
      holdStrip(theme, l, k.hold) +
      c.over
    );
  }
  return (
    c.under +
    title(theme, k.row.toUpperCase(), l, 28) +
    triangle(CENTER, 58, 28, k.direction === 'next' ? 'right' : 'left', arrow) +
    word(theme, range, l, 108, [theme.type.medium]) +
    caption(theme, `of ${String(k.total)}`, l, 130) +
    c.over
  );
}

export function renderPage(theme: Theme, k: PageKey): string {
  const l = functionLook(theme, k);
  const c = chrome(theme, l, '', k);
  const direction = k.direction ?? 'next';
  const hold = k.hold !== undefined;
  return (
    c.under +
    text(k.title?.toUpperCase() ?? `PAGE ${String(k.index)} / ${String(k.count)}`, {
      face: 'semibold',
      size: theme.type.small,
      tracking: 0.6,
      x: CENTER,
      y: hold ? 24 : 28,
      anchor: 'middle',
      fill: l.subtext,
    }) +
    triangle(
      CENTER,
      hold ? 52 : 62,
      hold ? 28 : 30,
      direction === 'next' ? 'right' : 'left',
      l.text,
    ) +
    word(
      theme,
      k.name,
      l,
      hold ? 92 : 116,
      hold ? [theme.type.medium + 2, theme.type.medium] : [theme.type.medium, theme.type.small],
    ) +
    (hold ? holdStrip(theme, l, k.hold ?? '') : '') +
    c.over
  );
}
