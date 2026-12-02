// Tuner key (docs/design/03-ux.md): a tap turns the unit's tuner on or off; while it is on the
// key shows the note, a cents scale with a needle, and whether the string is in tune.
//
// The unit sends tuner readings only to its 5-pin MIDI Out (docs/protocol/axe-fx-sysex.md), so
// without a 5-pin input the key still turns the tuner on and off but says the reading is on
// the unit. In tune: the pad lights green; close: an amber needle; far off: red.

import { mix } from '../color.ts';
import { formatCents, noteName, stringName, UNKNOWN } from '../format.ts';
import { sharpSign } from '../icons.ts';
import { CANVAS, type KeyState, type Look } from '../parts.ts';
import { line, path, roundRect } from '../svg.ts';
import { measure, text } from '../text.ts';
import type { Theme } from '../theme.ts';
import { caption, CENTER, chrome, functionLook, litLook, title, word } from './function.ts';

export interface TunerReadingView {
  /** 0 to 11, 0 = C. */
  readonly note: number;
  /** 0 to 5, 0 = low E. */
  readonly string?: number | undefined;
  /** Off the note, in cents (negative = flat). */
  readonly cents: number;
}

export interface TunerKey extends KeyState {
  readonly kind: 'tuner';
  /** The tuner is on (as last commanded); undefined = not known. */
  readonly on: boolean | undefined;
  /** A 5-pin input is set up and push data arrives on it. */
  readonly push: boolean;
  /** The latest reading while on; undefined = no signal yet. */
  readonly reading?: TunerReadingView | undefined;
}

type Zone = 'inTune' | 'close' | 'far';

export function tunerZone(theme: Theme, cents: number): Zone {
  const c = Math.abs(cents);
  if (c <= theme.tuner.inTuneCents) return 'inTune';
  if (c <= theme.tuner.closeCents) return 'close';
  return 'far';
}

const SCALE = { x: 14, w: CANVAS - 28, y: 98, h: 16 };

/** The note is the one thing to read from a distance: as big as the space above the scale. */
const NOTE_SIZE = 80;

/** Cents to x on the scale, clamped to its ends. */
export function centsX(theme: Theme, cents: number): number {
  const r = theme.tuner.rangeCents;
  const f = (Math.max(-r, Math.min(r, cents)) + r) / (2 * r);
  return SCALE.x + f * SCALE.w;
}

function scale(theme: Theme, l: Look, inTune: boolean): string {
  const tick = inTune ? mix(l.text, l.background, 0.45) : theme.line;
  const r = theme.tuner.rangeCents;
  let out = '';
  for (const c of [-r, -r / 2, 0, r / 2, r]) {
    const x = centsX(theme, c);
    const h = c === 0 ? SCALE.h + 8 : SCALE.h - 4;
    out += line(x, SCALE.y + SCALE.h / 2 - h / 2, x, SCALE.y + SCALE.h / 2 + h / 2, {
      stroke: c === 0 ? (inTune ? l.text : l.subtext) : tick,
      strokeWidth: c === 0 ? 3 : 2,
    });
  }
  out += line(SCALE.x, SCALE.y + SCALE.h / 2, SCALE.x + SCALE.w, SCALE.y + SCALE.h / 2, {
    stroke: tick,
    strokeWidth: 2,
  });
  return out;
}

function note(theme: Theme, reading: TunerReadingView | undefined, l: Look): string {
  if (reading === undefined) return word(theme, UNKNOWN, l, 82, [NOTE_SIZE]);
  const n = noteName(reading.note);
  const size = NOTE_SIZE;
  const w = measure(n.letter, { face: 'bold', size });
  const sharpW = n.sharp ? 28 : 0;
  const x = CENTER - (w + sharpW) / 2;
  let out = text(n.letter, { face: 'bold', size, x, y: 84, fill: l.text });
  if (n.sharp) out += sharpSign(x + w + 15, 30, 30, l.text);
  return out;
}

export function renderTuner(theme: Theme, k: TunerKey): string {
  const offline = k.offline === true;
  const on = k.on === true && !offline;
  if (!on || !k.push) {
    // Off, or on with nothing to show: the reading is on the unit's screen. The key says what
    // it is (TUNER) and whether the tuner is on; no caption about the 5-pin cable, which the
    // Setup Assistant explains (issue #20).
    const l = functionLook(theme, { ...k, lit: on, color: theme.accent.active });
    const c = chrome(theme, l, '', k);
    if (on || (k.on === undefined && !offline)) {
      return (
        c.under +
        title(theme, 'TUNER', l, 30) +
        word(theme, on ? 'ON' : UNKNOWN, l, 86) +
        caption(theme, on && !k.push ? 'on the unit' : '', l, 122) +
        c.over
      );
    }
    return (
      c.under +
      word(theme, 'TUNER', l, 84, [theme.type.medium + 6, theme.type.medium]) +
      caption(theme, offline ? 'OFFLINE' : '', l, 122) +
      c.over
    );
  }

  const reading = k.reading;
  const zone = reading === undefined ? undefined : tunerZone(theme, reading.cents);
  const inTune = zone === 'inTune';
  const l: Look = inTune ? litLook(theme, theme.tuner.inTune) : functionLook(theme, k);
  const c = chrome(theme, l, '', k);
  let out = c.under + note(theme, reading, l) + scale(theme, l, inTune);

  if (reading !== undefined && zone !== undefined) {
    const x = centsX(theme, reading.cents);
    const color = inTune ? l.text : zone === 'close' ? theme.tuner.close : theme.tuner.far;
    out += path(roundRect({ x: x - 4, y: SCALE.y - 8, w: 8, h: SCALE.h + 16 }, 4), {
      fill: color,
    });
    out += text(formatCents(reading.cents), {
      face: 'bold',
      size: theme.type.small + 3,
      tabular: true,
      x: 7,
      y: 138,
      fill: inTune ? l.text : color,
    });
    const s = reading.string === undefined ? '' : stringName(reading.string);
    if (s !== '')
      out += text(s, {
        face: 'semibold',
        size: theme.type.small,
        x: CANVAS - 7,
        y: 138,
        anchor: 'end',
        fill: l.subtext,
      });
  } else {
    out += caption(theme, 'no signal', l, 138);
  }
  return out + c.over;
}
