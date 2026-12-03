// Preset keys (docs/design/03-ux.md): the Preset action loads a fixed preset and shows its
// number and name, lit blue while it is the loaded one; the current-preset key shows whatever
// is loaded; Preset up/down steps one preset and shows the one it goes to.
//
// The name is what a player looks for, so it is big, on up to two lines; the number sits in a
// chip on top (filled while the preset is loaded). Without a name the number is big. A preset
// select waits for the unit to answer with the new preset: until then the key is pending
// (dashed frame, "LOADING").

import { formatPreset, UNKNOWN } from '../format.ts';
import { triangle } from '../icons.ts';
import { chip, chipWidth, type ChipStyle, type KeyState, type Look } from '../parts.ts';
import { balancedLines, fittedText, measure, splitLines } from '../text.ts';
import type { Theme } from '../theme.ts';
import {
  caption,
  CENTER,
  chrome,
  functionLook,
  holdStrip,
  title,
  WIDTH,
  word,
} from './function.ts';

export interface PresetKey extends KeyState {
  readonly kind: 'preset';
  /** 0-based, as the unit counts; undefined = not known yet (the current-preset key). */
  readonly number: number | undefined;
  readonly name?: string | undefined;
  /** This preset is the loaded one. */
  readonly active?: boolean | undefined;
  /** Shows the loaded preset, whatever it is (no fixed number): titled "CURRENT". */
  readonly current?: boolean | undefined;
}

export interface PresetStepKey extends KeyState {
  readonly kind: 'presetStep';
  readonly direction: 'up' | 'down';
  /** The preset a tap goes to (0-based); undefined = not known yet. */
  readonly next: number | undefined;
  readonly nextName?: string | undefined;
  /** Held down and repeating. */
  readonly held?: boolean | undefined;
  /** What a long press does, shown in the hold strip; undefined: no strip. */
  readonly hold?: string | undefined;
}

const NUMBER_CHIP = { size: 20, height: 26 } as const;

/**
 * The name on one big line; else on two, or three smaller ones, broken at spaces or inside
 * words written without them ("Plexi" / "Crunch"); else on two lines, narrowed or cut.
 */
export function nameLines(
  theme: Theme,
  name: string,
  l: Look,
  top: number,
  bottom: number,
): string {
  const big = theme.type.medium + 6;
  const small = theme.type.medium;
  const mid = (top + bottom) / 2;
  const style = (size: number) => ({ face: 'bold' as const, size });
  if (measure(name.trim(), style(big)) <= WIDTH) {
    return word(theme, name, l, mid + 12, [theme.type.large, big]);
  }
  const two = splitLines(name, style(big), WIDTH, 2);
  if (two?.length === 2) {
    return (
      word(theme, two[0] ?? '', l, mid - 4, [big]) + word(theme, two[1] ?? '', l, mid + 28, [big])
    );
  }
  const three =
    splitLines(name, style(small), WIDTH, 3, 3) ?? splitLines(name, style(small), WIDTH, 2);
  if (three?.length === 3) {
    const gap = small + 3;
    return three.map((line, i) => word(theme, line, l, mid + 9 + (i - 1) * gap, [small])).join('');
  }
  if (three?.length === 2) {
    return (
      word(theme, three[0] ?? '', l, mid - 2, [small]) +
      word(theme, three[1] ?? '', l, mid + 24, [small])
    );
  }
  // Too long even so: two lines at spaces, narrowed or cut.
  const lines = balancedLines(name, { face: 'bold', sizes: [big], maxWidth: WIDTH });
  if (lines.length < 2) return word(theme, name, l, mid + 12, [theme.type.large, big]);
  return (
    word(theme, lines[0] ?? '', l, mid - 4, [big]) + word(theme, lines[1] ?? '', l, mid + 28, [big])
  );
}

export function renderPreset(theme: Theme, k: PresetKey): string {
  const offline = k.offline === true;
  const active = k.active === true && !offline;
  const l = functionLook(theme, { ...k, lit: active, color: theme.accent.preset });
  const c = chrome(theme, l, '', k);
  const number = offline ? UNKNOWN : formatPreset(k.number);
  const name = offline ? '' : (k.name ?? '').trim();
  let out = c.under;

  const style: ChipStyle = {
    ...NUMBER_CHIP,
    fill: active ? theme.lit.text : theme.line,
    ink: active ? l.background : l.subtext,
    outline: !active,
  };
  const label = k.current === true ? 'CURRENT' : 'PRESET';
  if (name === '') {
    out += title(theme, label, l, 30);
    out += word(theme, number, l, 92, [theme.type.display]);
  } else {
    const w = chipWidth(number, style);
    out += chip(number, 7, 8, style);
    out += fittedText(label, {
      face: 'semibold',
      sizes: [theme.type.small + 2, theme.type.small],
      maxWidth: WIDTH - w - 6,
      tracking: 0.6,
      x: 7 + w + 6,
      y: 26,
      fill: l.subtext,
    }).svg;
    out += nameLines(theme, name, l, 40, 120);
  }
  const bottom = offline ? 'OFFLINE' : k.pending === true ? 'LOADING' : '';
  out += caption(theme, bottom, l, 136);
  return out + c.over;
}

export function renderPresetStep(theme: Theme, k: PresetStepKey): string {
  const offline = k.offline === true;
  const l = functionLook(theme, { ...k, lit: k.held === true });
  const c = chrome(theme, l, '', k);
  const arrow = offline ? theme.line : l.text;
  const next = offline ? 'OFFLINE' : formatPreset(k.next);
  const name = offline ? '' : (k.nextName ?? '').trim();
  if (k.hold !== undefined) {
    // The number moves up into the title; the name (or the number) takes the big line.
    return (
      c.under +
      title(theme, offline ? 'PRESET' : `PRESET ${next}`, l, 24) +
      triangle(CENTER, 50, 28, k.direction, arrow) +
      word(theme, name === '' ? next : name, l, 92, [theme.type.medium + 2, theme.type.medium]) +
      holdStrip(theme, l, k.hold) +
      c.over
    );
  }
  return (
    c.under +
    title(theme, 'PRESET', l, 26) +
    triangle(CENTER, 56, 34, k.direction, arrow) +
    word(theme, next, l, name === '' ? 118 : 104, [theme.type.medium + 4, theme.type.medium]) +
    caption(theme, name, l, 130) +
    c.over
  );
}
