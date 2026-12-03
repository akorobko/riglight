// MIDI message keys: send a program change or a control change to other gear (a switcher, an
// amp, a second unit) on any MIDI output. The key shows what it sends and where: the name the
// person gave it big, "PC 5" or "CC 64" under it, the port and channel on top. A CC toggle is
// lit while it is on; a one-shot key flashes as it sends. Riglight cannot read the other gear,
// so a toggle shows what it last sent, not what the gear is doing.

import type { KeyState } from '../parts.ts';
import type { Theme } from '../theme.ts';
import { caption, chrome, functionLook, title, word } from './function.ts';
import { nameLines } from './preset.ts';

export interface MidiKey extends KeyState {
  readonly kind: 'midi';
  /** The name given to the key; undefined: the message is the big line. */
  readonly name?: string | undefined;
  /** What it sends: "PC 5", "CC 64", "CC 64 · 127". */
  readonly message: string;
  /** Where: a short port name and the channel, "ZMACS · CH 2". */
  readonly target: string;
  /** A CC toggle: on (lit) or off; undefined for a one-shot key. */
  readonly on?: boolean | undefined;
  /** Just sent: lit for a moment. */
  readonly sent?: boolean | undefined;
  /** The port is not there: nothing can be sent. */
  readonly noPort?: boolean | undefined;
}

export function renderMidi(theme: Theme, k: MidiKey): string {
  const offline = k.offline === true || k.noPort === true;
  const lit = !offline && (k.on === true || k.sent === true);
  const l = functionLook(theme, { ...k, offline, lit, color: theme.accent.active });
  const c = chrome(theme, l, '', { ...k, offline });
  const name = (k.name ?? '').trim();
  let out = c.under + title(theme, k.target, l, 26);
  if (name === '') {
    out += word(theme, k.message, l, 88, [theme.type.large, theme.type.medium + 6]);
  } else {
    out += nameLines(theme, name, l, 34, 108);
  }
  const bottom = k.noPort
    ? 'NO PORT'
    : name === ''
      ? k.on === undefined
        ? ''
        : k.on
          ? 'ON'
          : 'OFF'
      : k.on === undefined
        ? k.message
        : `${k.message} ${k.on ? 'ON' : 'OFF'}`;
  out += caption(theme, bottom, l, 134);
  return out + c.over;
}
