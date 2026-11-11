// Status key (docs/design/03-ux.md): the link to the unit at a glance. A link dot and word on
// top (green live, amber connecting or syncing, red no reply, grey off), the unit's model
// large, then its firmware and how updates arrive (Polling or Real time, see
// docs/design/02-architecture.md), or why the link is down. Tap opens the Control Center (M5).

import { mix } from '../color.ts';
import { circle } from '../svg.ts';
import { background, CANVAS, look, rule } from '../parts.ts';
import { balancedLines, fittedText, fitText, text } from '../text.ts';
import type { Theme } from '../theme.ts';
import { holdStrip } from './function.ts';

/** The adaptor's connection states (packages/model ConnectionState). */
export type LinkState = 'idle' | 'probing' | 'syncing' | 'live' | 'stale';

export interface StatusKey {
  readonly kind: 'status';
  readonly link: LinkState;
  /** The unit's model, e.g. "Axe-Fx III". */
  readonly device?: string | undefined;
  /** "33.01". */
  readonly firmware?: string | undefined;
  /** How state arrives now: polled over USB, or pushed on the 5-pin input. */
  readonly updates?: 'polling' | 'realtime' | undefined;
  /** Heartbeat: toggled on each answered poll while live, so the dot blinks. */
  readonly beat?: boolean | undefined;
  /** Why the link is down, e.g. "No Axe-Fx port". */
  readonly message?: string | undefined;
  /** What a long press does, shown in the hold strip; undefined: no strip. */
  readonly hold?: string | undefined;
}

const WORDS: Readonly<Record<LinkState, string>> = {
  idle: 'OFF',
  probing: 'CONNECTING',
  syncing: 'SYNCING',
  live: 'LIVE',
  stale: 'NO REPLY',
};

const X = 7;
const WIDTH = CANVAS - 2 * X;

export function renderStatus(theme: Theme, k: StatusKey): string {
  const down = k.link === 'idle' || k.link === 'stale';
  const l = look(theme, {});
  const t = theme.type;
  const color =
    k.link === 'live'
      ? theme.link.live
      : k.link === 'stale'
        ? theme.link.lost
        : k.link === 'idle'
          ? theme.link.idle
          : theme.link.busy;
  let out = background(theme, l);

  // Link dot (dimmed between heartbeats) and word, big enough to read from an angle.
  const dotFill = k.link === 'live' && k.beat === false ? mix(color, l.background, 0.6) : color;
  out += circle(X + 8, 21, 8, { fill: dotFill });
  out += fittedText(WORDS[k.link], {
    face: 'bold',
    sizes: [t.medium, t.small + 3, t.small],
    maxWidth: WIDTH - 22,
    minScaleX: 0.75,
    tracking: 0.4,
    x: X + 22,
    y: 29,
    fill: color,
  }).svg;

  // The model, on up to two lines.
  const extras = k.link === 'live' || k.link === 'syncing';
  const size = t.medium + 6;
  const device = (k.device ?? '').trim();
  let y = 68;
  let modelLines = 1;
  if (device !== '') {
    const lines = balancedLines(device, { face: 'bold', sizes: [size], maxWidth: WIDTH });
    modelLines = lines.length;
    if (lines.length > 1) y = 60;
    for (const line of lines) {
      out += fittedText(line, {
        face: 'bold',
        sizes: [size, t.medium],
        maxWidth: WIDTH,
        minScaleX: 0.78,
        x: X,
        y,
        fill: down ? l.subtext : l.text,
      }).svg;
      y += 28;
    }
  } else {
    out += text('No unit', { face: 'bold', size, x: X, y, fill: l.subtext });
  }

  if (k.hold !== undefined) {
    // One line above the strip: how updates arrive, or why the link is down.
    const line = extras
      ? k.updates === 'realtime'
        ? 'REAL TIME'
        : k.updates === 'polling'
          ? 'POLLING'
          : ''
      : (k.message ??
        (k.link === 'idle' ? 'Not connected' : k.link === 'stale' ? 'No reply' : 'Waiting'));
    if (line !== '' && modelLines < 2) {
      out += fittedText(line, {
        face: 'semibold',
        sizes: [t.small + 2, t.small],
        maxWidth: WIDTH,
        minScaleX: 0.75,
        tracking: 0.4,
        x: X,
        y: 96,
        fill: extras ? (k.updates === 'realtime' ? theme.link.live : l.subtext) : color,
      }).svg;
    }
    return out + holdStrip(theme, l, k.hold);
  }

  if (!extras) {
    const message =
      k.message ??
      (k.link === 'idle'
        ? 'Not connected'
        : k.link === 'stale'
          ? 'Unit not answering'
          : 'Waiting for reply');
    const lines = balancedLines(message, { face: 'semibold', sizes: [t.small], maxWidth: WIDTH });
    const lineH = t.small + 4;
    let my = 136 - (lines.length - 1) * lineH;
    for (const line of lines) {
      const fit = fitText(line, { face: 'semibold', sizes: [t.small], maxWidth: WIDTH });
      out += text(fit.text, {
        face: 'semibold',
        size: fit.size,
        scaleX: fit.scaleX,
        x: X,
        y: my,
        fill: down ? color : l.subtext,
      });
      my += lineH;
    }
    return out;
  }

  out += rule(X, CANVAS - X, 98, theme.line);
  if (k.firmware !== undefined) {
    out += fittedText(`FW ${k.firmware}`, {
      face: 'bold',
      sizes: [t.small + 3],
      maxWidth: WIDTH,
      x: X,
      y: 120,
      fill: l.text,
    }).svg;
  }
  if (k.updates !== undefined) {
    out += fittedText(k.updates === 'realtime' ? 'REAL TIME' : 'POLLING', {
      face: 'semibold',
      sizes: [t.small],
      maxWidth: WIDTH,
      tracking: 0.4,
      x: X,
      y: 140,
      fill: k.updates === 'realtime' ? theme.link.live : l.subtext,
    }).svg;
  }
  return out;
}
