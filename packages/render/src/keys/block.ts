// Block keys (docs/design/03-ux.md): one block of the loaded preset. Tap toggles bypass; the
// key shows the block type's icon, its name ("AMP 1"), whether it is engaged, and its channel
// when it has more than one.
//
// Engaged: the pad lit in the block category's colour and a filled lamp. Bypassed: the plain
// background, an outlined lamp, the name and icon dimmed. Channels: one chip per channel the
// block has (A to D), the current one filled. A block the loaded preset doesn't have keeps its
// name, greyed, with "NOT IN PRESET".
//
// The Block channel key shows one block's channel big, with a dot per channel.

import { blockIcon, blockTypeInfo } from '../block-icons.ts';
import { mix } from '../color.ts';
import { UNKNOWN } from '../format.ts';
import {
  CANVAS,
  chipRow,
  chipsWidth,
  dimmed,
  type ChipStyle,
  type KeyState,
  type Look,
  type Placed,
} from '../parts.ts';
import { circle, path, roundRect } from '../svg.ts';
import { fittedText } from '../text.ts';
import type { Theme } from '../theme.ts';
import { caption, CENTER, chrome, functionLook, holdStrip, WIDTH, word } from './function.ts';

export interface BlockKey extends KeyState {
  readonly kind: 'block';
  /** Block type id from the device profile ("amp", "delay"); undefined or unknown: generic. */
  readonly type?: string | undefined;
  /** What the key calls the block, e.g. "AMP 1", "DLY 2". */
  readonly label: string;
  /** undefined = not known yet. */
  readonly bypassed: boolean | undefined;
  /** Current channel, 0 = A. */
  readonly channel?: number | undefined;
  /** How many channels the block has (1 to 4). */
  readonly channels?: number | undefined;
  /** The loaded preset has no such block. */
  readonly missing?: boolean | undefined;
  /** What a long press does, shown in the hold strip; undefined: no strip. */
  readonly hold?: string | undefined;
}

export interface BlockChannelKey extends KeyState {
  readonly kind: 'blockChannel';
  readonly type?: string | undefined;
  readonly label: string;
  readonly channel: number | undefined;
  readonly channels?: number | undefined;
  readonly missing?: boolean | undefined;
  /**
   * A key that picks one channel (0 = A), as in the block detail overlay: it shows that
   * channel's letter, lit in the block's colour while it is the current one.
   */
  readonly select?: number | undefined;
}

export const CHANNEL_LETTERS = ['A', 'B', 'C', 'D'] as const;

/** Channel letter: 0 -> "A"; out of range -> "––". */
export function channelLetter(channel: number | undefined): string {
  return channel === undefined ? UNKNOWN : (CHANNEL_LETTERS[channel] ?? UNKNOWN);
}

const ICON = 34;
const ICON_CX = 7 + ICON / 2;
const ICON_CY = 8 + ICON / 2;
const LAMP = { w: 30, h: 10, y: 20 };

/** The on/off lamp in the top right corner: filled when engaged, outlined when bypassed. */
function lamp(theme: Theme, on: boolean | undefined, color: string, l: Look): string {
  const box = { x: CANVAS - 7 - LAMP.w, y: LAMP.y, w: LAMP.w, h: LAMP.h };
  if (on === true) return path(roundRect(box, LAMP.h / 2), { fill: color });
  return path(
    roundRect({ x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2 }, LAMP.h / 2 - 1),
    {
      stroke: l.offline
        ? theme.offline.subtext
        : on === undefined
          ? theme.accent.pending
          : theme.line,
      strokeWidth: 2,
      dash: on === undefined ? [4, 3] : undefined,
    },
  );
}

function channelChips(
  theme: Theme,
  channel: number | undefined,
  channels: number,
  l: Look,
  lit: string,
): Placed[] {
  return CHANNEL_LETTERS.slice(0, channels).map((letter, i): Placed => {
    const on = i === channel;
    const style: ChipStyle = {
      size: 21,
      height: 28,
      fill: on ? lit : theme.line,
      ink: on ? mix(l.background, '#000000', 0.4) : l.subtext,
      outline: !on,
    };
    return { label: letter, style };
  });
}

export function renderBlock(theme: Theme, k: BlockKey): string {
  const info = blockTypeInfo(k.type);
  const color = k.tint ?? theme.blocks[info.category];
  const offline = k.offline === true;
  const missing = k.missing === true && !offline;
  const engaged = k.bypassed === false && !offline && !missing;
  const l = functionLook(theme, { ...k, tint: undefined, lit: engaged, color });
  const c = chrome(theme, l, '', { ...k, pending: k.pending === true && !missing });
  const quiet = offline || missing || k.bypassed !== false;
  const ink = quiet ? l.subtext : l.text;
  let out = c.under;

  out += blockIcon(
    info.icon,
    ICON_CX,
    ICON_CY,
    ICON,
    offline || missing ? l.subtext : quiet ? dimmed(color, l.background, 0.35) : theme.lit.text,
  );
  if (!offline && !missing)
    out += lamp(theme, k.bypassed === undefined ? undefined : !k.bypassed, color, l);

  const channels = Math.max(0, Math.min(4, Math.round(k.channels ?? 0)));
  // With a hold strip the name and the channel chips move up above it.
  const hold = k.hold !== undefined && !offline && !missing && channels > 1;
  out += fittedText(k.label.toUpperCase(), {
    face: 'bold',
    sizes: hold
      ? [theme.type.medium + 6, theme.type.medium]
      : [theme.type.large, theme.type.medium + 6, theme.type.medium],
    maxWidth: WIDTH,
    minScaleX: 0.75,
    x: CENTER,
    y: hold ? 66 : 90,
    anchor: 'middle',
    fill: ink,
  }).svg;

  if (offline) out += caption(theme, 'OFFLINE', l, 128);
  else if (missing) out += caption(theme, 'NOT IN PRESET', l, 128);
  else if (channels > 1) {
    const chips = channelChips(
      theme,
      k.channel,
      channels,
      l,
      engaged ? theme.lit.text : theme.normal.text,
    );
    const w = chipsWidth(chips, 5);
    out += chipRow(
      chips,
      CENTER - w / 2,
      hold ? 72 : 104,
      WIDTH,
      5,
      chips[0]?.style ?? ({} as ChipStyle),
    );
    if (hold) out += holdStrip(theme, l, k.hold ?? '');
  } else {
    const state = k.bypassed === undefined ? UNKNOWN : k.bypassed ? 'BYPASSED' : 'ENGAGED';
    out += caption(theme, state, l, 126, quiet ? l.subtext : l.text);
  }
  return out + c.over;
}

export function renderBlockChannel(theme: Theme, k: BlockChannelKey): string {
  const info = blockTypeInfo(k.type);
  const offline = k.offline === true;
  const missing = k.missing === true && !offline;
  const color = k.tint ?? theme.blocks[info.category];
  const selected = k.select !== undefined && k.select === k.channel && !missing;
  const l = functionLook(theme, { ...k, tint: undefined, lit: selected, color });
  const c = chrome(theme, l, '', { ...k, pending: k.pending === true && !missing });
  let out = c.under;
  out += blockIcon(
    info.icon,
    7 + 13,
    8 + 13,
    26,
    offline || missing ? l.subtext : selected ? theme.lit.text : color,
  );
  out += fittedText(k.label.toUpperCase(), {
    face: 'semibold',
    sizes: [theme.type.small + 3, theme.type.small],
    maxWidth: WIDTH - 34,
    minScaleX: 0.8,
    tracking: 0.4,
    x: 7 + 34,
    y: 28,
    fill: l.subtext,
  }).svg;
  const letter =
    k.select !== undefined
      ? channelLetter(k.select)
      : offline || missing
        ? UNKNOWN
        : channelLetter(k.channel);
  out += word(theme, letter, l, 102, [theme.type.display]);

  const channels = Math.max(0, Math.min(4, Math.round(k.channels ?? 0)));
  if (offline) out += caption(theme, 'OFFLINE', l, 134);
  else if (missing) out += caption(theme, 'NOT IN PRESET', l, 134);
  else if (channels > 1) {
    const gap = 18;
    const x0 = CENTER - ((channels - 1) * gap) / 2;
    for (let i = 0; i < channels; i++) {
      out +=
        i === k.channel
          ? circle(x0 + i * gap, 128, 5, { fill: l.text })
          : circle(x0 + i * gap, 128, 4, { stroke: theme.line, strokeWidth: 2 });
    }
  }
  return out + c.over;
}
