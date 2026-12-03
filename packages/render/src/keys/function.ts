// Shared layout for function keys (scenes, tempo, the looper, navigation): a small title on
// top, one big word or symbol in the middle, a caption at the bottom. "Lit" keys (the active
// scene, a lit looper button) take a tint of their colour on the pad.

import { contrast, mix, type Hex } from '../color.ts';
import {
  background,
  CANVAS,
  frame,
  look,
  PAD,
  PAD_RADIUS,
  type KeyState,
  type Look,
} from '../parts.ts';
import { circle, path, rect, roundRect } from '../svg.ts';
import { fittedText } from '../text.ts';
import type { Theme } from '../theme.ts';

export const CENTER = CANVAS / 2;
export const WIDTH = CANVAS - 2 * 7;

/** `color` darkened just enough for white text on it at 4.5:1 (WCAG AA). */
export function padFor(color: string): Hex {
  let pad = mix(color, '#000000', 0);
  for (let t = 0.05; contrast(pad, '#ffffff') < 4.5 && t <= 1; t += 0.05) {
    pad = mix(color, '#000000', t);
  }
  return pad;
}

/** Colours of a key lit in `color`: a dark tint of it on the pad, white text. */
export function litLook(theme: Theme, color: string): Look {
  const base = theme.normal.background;
  if (theme.vivid === true) {
    const background = padFor(color);
    // The small text: a light tint of the colour, as light as 4.5:1 on the pad needs.
    let subtext: Hex = '#ffffff';
    for (const t of [0.7, 0.8, 0.9]) {
      const c = mix(color, '#ffffff', t);
      if (contrast(c, background) >= 4.5) {
        subtext = c;
        break;
      }
    }
    return { background, text: '#ffffff', subtext, offline: false };
  }
  return {
    background: mix(color, base, 0.72),
    text: theme.lit.text,
    subtext: mix(color, '#ffffff', 0.55),
    offline: false,
  };
}

/**
 * Normal, lit (in `color`) or offline colours. A lit key shows its tint on the pad, with no
 * frame: a frame at the key's edge bends under the keycap.
 */
export function functionLook(
  theme: Theme,
  s: KeyState & { readonly lit?: boolean | undefined; readonly color?: string | undefined },
): Look {
  if (s.offline === true) return look(theme, s);
  if (s.lit !== true) {
    const l = look(theme, s);
    const own = s.tint ?? s.color;
    // Colourful: an unlit key keeps a faint tint of its colour.
    if (theme.vivid === true && own !== undefined) {
      return { ...l, background: mix(own, l.background, 0.86), subtext: mix(own, l.subtext, 0.65) };
    }
    // A key with a colour the person picked shows it while unlit too, in its small text.
    return s.tint === undefined ? l : { ...l, subtext: mix(s.tint, l.text, 0.2) };
  }
  return litLook(theme, s.tint ?? s.color ?? theme.lit.frame);
}

/**
 * Background, and the frame on top: `keyFrame` (a save waiting for its second tap), or a
 * dashed one while pending.
 */
export function chrome(
  theme: Theme,
  l: Look,
  keyFrame: string,
  s: KeyState,
): { readonly under: string; readonly over: string } {
  const pending = s.pending === true && s.offline !== true;
  const plain = l.background === theme.normal.background;
  const over = pending
    ? frame(plain ? theme.accent.pending : l.text, theme.frame.pending, theme.frame.dash)
    : keyFrame;
  return { under: background(theme, l), over };
}

/** A small title centred at the top. */
export function title(theme: Theme, s: string, l: Look, y = 30): string {
  return fittedText(s, {
    face: 'semibold',
    sizes: [theme.type.small],
    maxWidth: WIDTH,
    tracking: 0.6,
    x: CENTER,
    y,
    anchor: 'middle',
    fill: l.subtext,
  }).svg;
}

/** The big word in the middle. */
export function word(theme: Theme, s: string, l: Look, y = 84, sizes?: readonly number[]): string {
  return fittedText(s, {
    face: 'bold',
    sizes: sizes ?? [theme.type.large, theme.type.medium],
    maxWidth: WIDTH,
    minScaleX: 0.75,
    x: CENTER,
    y,
    anchor: 'middle',
    fill: l.text,
  }).svg;
}

/** A small caption centred at the bottom. */
export function caption(theme: Theme, s: string, l: Look, y = 122, fill?: string): string {
  if (s === '') return '';
  return fittedText(s, {
    face: 'semibold',
    sizes: [theme.type.small],
    maxWidth: WIDTH,
    tracking: 0.3,
    x: CENTER,
    y,
    anchor: 'middle',
    fill: fill ?? l.subtext,
  }).svg;
}

/** The on/off lamp at the top of a toggle: filled when on, an outline when off. */
export function lamp(on: boolean | undefined, color: string, l: Look, theme: Theme): string {
  const box = { x: CENTER - 16, y: 10, w: 32, h: 8 };
  if (on === true && !l.offline) return path(roundRect(box, 4), { fill: color });
  const outline = on === undefined ? theme.accent.pending : theme.line;
  return path(roundRect({ x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2 }, 3), {
    stroke: l.offline ? theme.offline.subtext : outline,
    strokeWidth: 2,
    dash: on === undefined ? [4, 3] : undefined,
  });
}

/** Top of the hold strip: keys that show one keep their content above it. */
export const HOLD_TOP = 102;

/**
 * The hold strip at the bottom of a key with a long press: a darker band, a press-and-hold
 * mark and what holding the key does ("EXIT", "SCROLL"), in type a size above small, so it
 * reads at 16 px on an XL and 14 px on the 72 px keys.
 */
export function holdStrip(theme: Theme, l: Look, label: string): string {
  const band = mix(l.background, '#000000', 0.45);
  const ink = l.offline ? theme.offline.subtext : l.subtext;
  const y = (HOLD_TOP + CANVAS) / 2 + 2;
  return (
    // On the pad only: colour never reaches the key's edge, which the keycap bends. Rounded
    // at the bottom like the pad, square at the top (a second rect over the top corners).
    rect(
      { x: PAD.x, y: HOLD_TOP, w: PAD.w, h: PAD.y + PAD.h - HOLD_TOP },
      { fill: band },
      PAD_RADIUS,
    ) +
    rect({ x: PAD.x, y: HOLD_TOP, w: PAD.w, h: PAD_RADIUS }, { fill: band }) +
    circle(19, y, 10, { stroke: ink, strokeWidth: 2.6 }) +
    circle(19, y, 4.5, { fill: ink }) +
    fittedText(label, {
      face: 'semibold',
      sizes: [theme.type.small + 4, theme.type.small + 2],
      maxWidth: CANVAS - 36 - 4,
      minScaleX: 0.75,
      tracking: 0.3,
      x: 36,
      y: y + (theme.type.small + 4) * 0.36,
      fill: ink,
    }).svg
  );
}
