// Tap tempo key (docs/design/03-ux.md): a tap sends a tap; the key shows the tempo in BPM. With
// a 5-pin input the unit's beat arrives on every downbeat and the key flashes with it (the
// FrameScheduler turns `beat` on for one frame); without one there is no flash, and the key
// says how it got the tempo. Pending while a tapped or set tempo waits for the unit's answer.

import { formatBpm } from '../format.ts';
import { CANVAS, type KeyState } from '../parts.ts';
import { circle } from '../svg.ts';
import type { Theme } from '../theme.ts';
import { caption, chrome, functionLook, title, word } from './function.ts';

export interface TempoKey extends KeyState {
  readonly kind: 'tempo';
  readonly bpm: number | undefined;
  /** A 5-pin input brings the beat. */
  readonly push: boolean;
  /** On the beat: the flash frame. */
  readonly beat?: boolean | undefined;
}

export function renderTempo(theme: Theme, k: TempoKey): string {
  const offline = k.offline === true;
  const flash = k.push && k.beat === true && !offline;
  const l = functionLook(theme, { ...k, lit: flash, color: theme.accent.beat });
  const c = chrome(theme, l, '', k);
  let out = c.under + title(theme, 'TEMPO', l, 30);
  if (k.push && !offline) {
    // The beat lamp: filled on the beat, a ring between beats.
    out += flash
      ? circle(CANVAS - 18, 22, 8, { fill: theme.lit.text })
      : circle(CANVAS - 18, 22, 7, { stroke: theme.accent.beat, strokeWidth: 2 });
  }
  out += word(theme, offline ? '––' : formatBpm(k.bpm), l, 96, [
    theme.type.display,
    theme.type.large,
  ]);
  out += caption(theme, offline ? 'OFFLINE' : k.push ? 'BPM' : 'BPM · tap', l, 128);
  return out + c.over;
}
