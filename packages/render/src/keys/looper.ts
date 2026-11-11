// Looper keys (docs/design/03-ux.md): one key per looper button (record, play, undo, once,
// reverse, half speed), each showing the looper state that belongs to it, read with function
// 0F (docs/protocol/axe-fx-sysex.md).
//
// Record lights red while recording and amber while overdubbing; Play lights green while the
// loop plays; Once, Reverse and Half light blue while their mode is on. Undo never lights.
// The bottom line says what the looper is doing.

import { playTriangle, recordDot, stopSquare, triangle, undoArrow } from '../icons.ts';
import type { KeyState } from '../parts.ts';
import type { Theme } from '../theme.ts';
import { caption, CENTER, chrome, functionLook, title, word } from './function.ts';

export type LooperButton = 'record' | 'play' | 'undo' | 'once' | 'reverse' | 'half';

/** The looper's state bits (function 0F); undefined = not read yet. */
export interface LooperState {
  readonly record: boolean;
  readonly play: boolean;
  readonly overdub: boolean;
  readonly once: boolean;
  readonly reverse: boolean;
  readonly half: boolean;
}

export interface LooperKey extends KeyState {
  readonly kind: 'looper';
  readonly button: LooperButton;
  readonly state: LooperState | undefined;
}

const LABELS: Readonly<Record<LooperButton, string>> = {
  record: 'RECORD',
  play: 'PLAY',
  undo: 'UNDO',
  once: 'ONCE',
  reverse: 'REVERSE',
  half: 'HALF',
};

/** What the looper is doing, in a word. */
export function looperActivity(s: LooperState | undefined): string {
  if (s === undefined) return '––';
  if (s.overdub) return 'overdubbing';
  if (s.record) return 'recording';
  if (s.play) return 'playing';
  return 'stopped';
}

export function renderLooper(theme: Theme, k: LooperKey): string {
  const offline = k.offline === true;
  const s = offline ? undefined : k.state;
  const a = theme.accent;
  const lit: { on: boolean; color: string } = (() => {
    switch (k.button) {
      case 'record':
        return s?.overdub === true
          ? { on: true, color: a.overdub }
          : { on: s?.record === true, color: a.record };
      case 'play':
        return { on: s?.play === true, color: a.play };
      case 'undo':
        return { on: false, color: a.active };
      default:
        return { on: s?.[k.button] === true, color: a.active };
    }
  })();
  const l = functionLook(theme, { ...k, lit: lit.on, color: lit.color });
  const c = chrome(theme, l, '', k);
  const ink = offline ? l.subtext : lit.on ? l.text : k.button === 'record' ? a.record : l.text;
  const cy = 66;
  const icon = (() => {
    switch (k.button) {
      case 'record':
        return recordDot(CENTER, cy, 38, ink);
      case 'play':
        return s?.play === true
          ? stopSquare(CENTER, cy, 32, ink)
          : playTriangle(CENTER, cy, 38, ink);
      case 'undo':
        return undoArrow(CENTER, cy, 40, ink);
      case 'once':
        return word(theme, '1×', { ...l, text: ink }, cy + 15, [theme.type.large + 6]);
      case 'reverse':
        return (
          triangle(CENTER - 10, cy, 30, 'left', ink) + triangle(CENTER + 12, cy, 30, 'left', ink)
        );
      case 'half':
        return word(theme, '½', { ...l, text: ink }, cy + 15, [theme.type.large + 6]);
    }
  })();
  const label =
    k.button === 'record' && s?.overdub === true
      ? 'OVERDUB'
      : k.button === 'play' && s?.play === true
        ? 'STOP'
        : LABELS[k.button];
  return (
    c.under +
    title(theme, 'LOOPER', l, 24) +
    icon +
    word(theme, label, l, 118, [theme.type.medium]) +
    caption(theme, offline ? 'OFFLINE' : looperActivity(s), l, 138) +
    c.over
  );
}
