// Block-type icons, drawn in code (our own drawings, no vendor artwork): one small picture per
// kind of block, and the colour category each block type belongs to. Block types are the ids
// of the device profiles in packages/model (`BlockType.type`, e.g. "amp", "delay"); a type
// this table doesn't know gets the generic icon and the utility colour.
//
// Every icon is drawn in a square `size` px wide centred on (cx, cy), with strokes about a
// tenth of its size, so it reads at 72 px keys too. Strokes only where a shape is a line;
// filled shapes stay inside the square (the SVG subset test checks the canvas bounds).

import { circle, line, num, path, polygon, roundRect } from './svg.ts';
import type { BlockCategory } from './theme.ts';

export type BlockIcon =
  | 'amp'
  | 'cab'
  | 'drive'
  | 'delay'
  | 'reverb'
  | 'wave'
  | 'pitch'
  | 'wah'
  | 'compressor'
  | 'gate'
  | 'graphicEq'
  | 'parametricEq'
  | 'filter'
  | 'volume'
  | 'looper'
  | 'input'
  | 'output'
  | 'mixer'
  | 'synth'
  | 'voice'
  | 'enhancer'
  | 'ringMod'
  | 'crossover'
  | 'send'
  | 'generic';

interface TypeInfo {
  readonly icon: BlockIcon;
  readonly category: BlockCategory;
}

const TYPES: Readonly<Record<string, TypeInfo>> = {
  amp: { icon: 'amp', category: 'amp' },
  cab: { icon: 'cab', category: 'cab' },
  irPlayer: { icon: 'cab', category: 'cab' },
  drive: { icon: 'drive', category: 'drive' },
  enhancer: { icon: 'enhancer', category: 'drive' },
  compressor: { icon: 'compressor', category: 'dynamics' },
  multibandComp: { icon: 'compressor', category: 'dynamics' },
  gate: { icon: 'gate', category: 'dynamics' },
  graphicEq: { icon: 'graphicEq', category: 'eq' },
  parametricEq: { icon: 'parametricEq', category: 'eq' },
  filter: { icon: 'filter', category: 'eq' },
  wah: { icon: 'wah', category: 'eq' },
  formant: { icon: 'voice', category: 'eq' },
  crossover: { icon: 'crossover', category: 'eq' },
  chorus: { icon: 'wave', category: 'modulation' },
  flanger: { icon: 'wave', category: 'modulation' },
  phaser: { icon: 'wave', category: 'modulation' },
  rotary: { icon: 'wave', category: 'modulation' },
  tremolo: { icon: 'wave', category: 'modulation' },
  ringMod: { icon: 'ringMod', category: 'modulation' },
  pitch: { icon: 'pitch', category: 'pitch' },
  synth: { icon: 'synth', category: 'pitch' },
  vocoder: { icon: 'voice', category: 'pitch' },
  resonator: { icon: 'wave', category: 'pitch' },
  delay: { icon: 'delay', category: 'delay' },
  multitapDelay: { icon: 'delay', category: 'delay' },
  megatapDelay: { icon: 'delay', category: 'delay' },
  tenTapDelay: { icon: 'delay', category: 'delay' },
  plexDelay: { icon: 'delay', category: 'delay' },
  reverb: { icon: 'reverb', category: 'reverb' },
  looper: { icon: 'looper', category: 'looper' },
  input: { icon: 'input', category: 'utility' },
  output: { icon: 'output', category: 'utility' },
  volumePan: { icon: 'volume', category: 'utility' },
  mixer: { icon: 'mixer', category: 'utility' },
  multiplexer: { icon: 'mixer', category: 'utility' },
  feedbackSend: { icon: 'send', category: 'utility' },
  feedbackReturn: { icon: 'send', category: 'utility' },
};

/** The icon and colour category of a block type. */
export function blockTypeInfo(type: string | undefined): TypeInfo {
  return (type === undefined ? undefined : TYPES[type]) ?? { icon: 'generic', category: 'utility' };
}

/** Every icon, for the contact sheet. */
export const BLOCK_ICONS: readonly BlockIcon[] = [
  'amp',
  'cab',
  'drive',
  'delay',
  'reverb',
  'wave',
  'pitch',
  'wah',
  'compressor',
  'gate',
  'graphicEq',
  'parametricEq',
  'filter',
  'volume',
  'looper',
  'input',
  'output',
  'mixer',
  'synth',
  'voice',
  'enhancer',
  'ringMod',
  'crossover',
  'send',
  'generic',
];

/** Draws `icon` in a `size` square centred on (cx, cy). */
export function blockIcon(
  icon: BlockIcon,
  cx: number,
  cy: number,
  size: number,
  color: string,
): string {
  const x0 = cx - size / 2;
  const y0 = cy - size / 2;
  // Unit coordinates (0 to 1 across the square) to canvas coordinates.
  const X = (u: number) => x0 + u * size;
  const Y = (v: number) => y0 + v * size;
  const P = (u: number, v: number) => `${num(X(u))} ${num(Y(v))}`;
  const sw = Math.max(2, size * 0.1);
  const stroke = (d: string, w = sw) => path(d, { stroke: color, strokeWidth: w });
  const fill = (d: string) => path(d, { fill: color });
  const box = (u: number, v: number, w: number, h: number, r = 0) =>
    path(roundRect({ x: X(u), y: Y(v), w: w * size, h: h * size }, r * size), { fill: color });
  const outline = (u: number, v: number, w: number, h: number, r = 0) =>
    path(
      roundRect(
        { x: X(u) + sw / 2, y: Y(v) + sw / 2, w: w * size - sw, h: h * size - sw },
        Math.max(0, r * size - sw / 2),
      ),
      { stroke: color, strokeWidth: sw },
    );
  const ring = (u: number, v: number, r: number, w = sw) =>
    circle(X(u), Y(v), r * size - w / 2, { stroke: color, strokeWidth: w });
  const knob = (u: number, v: number, r: number) => circle(X(u), Y(v), r * size, { fill: color });
  const seg = (u1: number, v1: number, u2: number, v2: number, w = sw) =>
    line(X(u1), Y(v1), X(u2), Y(v2), { stroke: color, strokeWidth: w });
  const poly = (pts: readonly (readonly [number, number])[]) =>
    fill(polygon(pts.map(([u, v]) => [X(u), Y(v)] as const)));

  switch (icon) {
    case 'amp':
      // A head: a cabinet with a control strip of three knobs and a grille below.
      return (
        outline(0, 0.12, 1, 0.76, 0.1) +
        knob(0.25, 0.34, 0.06) +
        knob(0.5, 0.34, 0.06) +
        knob(0.75, 0.34, 0.06) +
        seg(0.2, 0.6, 0.8, 0.6, sw * 0.8) +
        seg(0.2, 0.72, 0.8, 0.72, sw * 0.8)
      );
    case 'cab':
      // A speaker cabinet: a square with a cone and its dust cap.
      return outline(0.04, 0.04, 0.92, 0.92, 0.1) + ring(0.5, 0.5, 0.3) + knob(0.5, 0.5, 0.08);
    case 'drive':
      // A stomp box: a knob and a footswitch.
      return (
        outline(0.16, 0, 0.68, 1, 0.12) +
        knob(0.5, 0.28, 0.1) +
        ring(0.5, 0.72, 0.13, sw * 0.8) +
        seg(0.5, 0.28, 0.5, 0.16, sw * 0.6)
      );
    case 'delay':
      // Repeats: one strong dot and three fading ones.
      return (
        knob(0.12, 0.5, 0.12) +
        knob(0.4, 0.5, 0.095) +
        knob(0.65, 0.5, 0.07) +
        knob(0.86, 0.5, 0.045)
      );
    case 'reverb': {
      // A tail: a dense run of lines falling off.
      let out = '';
      const n = 7;
      for (let i = 0; i < n; i++) {
        const u = 0.08 + (i * 0.84) / (n - 1);
        const h = 0.84 * (1 - i / n) ** 1.4;
        out += seg(u, 0.92, u, 0.92 - h, sw * 0.75);
      }
      return out;
    }
    case 'wave':
      // Modulation: one period of a sine, as two cubic curves.
      return stroke(
        `M${P(0.04, 0.5)}C${P(0.2, 0.05)} ${P(0.34, 0.05)} ${P(0.5, 0.5)}` +
          `C${P(0.66, 0.95)} ${P(0.8, 0.95)} ${P(0.96, 0.5)}`,
      );
    case 'pitch':
      // Pitch up and down.
      return (
        poly([
          [0.28, 0.06],
          [0.5, 0.42],
          [0.06, 0.42],
        ]) +
        poly([
          [0.5, 0.58],
          [0.94, 0.58],
          [0.72, 0.94],
        ]) +
        seg(0.28, 0.4, 0.28, 0.92) +
        seg(0.72, 0.08, 0.72, 0.6)
      );
    case 'wah':
      // A rocker pedal on its base.
      return (
        poly([
          [0.04, 0.62],
          [0.9, 0.22],
          [0.96, 0.36],
          [0.1, 0.76],
        ]) + box(0.04, 0.82, 0.92, 0.14, 0.05)
      );
    case 'compressor':
      // A transfer curve with a knee: rising, then flat above the threshold.
      return (
        stroke(`M${P(0.06, 0.94)}L${P(0.46, 0.46)}Q${P(0.58, 0.32)} ${P(0.94, 0.26)}`) +
        seg(0.06, 0.06, 0.06, 0.94, sw * 0.6) +
        seg(0.06, 0.94, 0.94, 0.94, sw * 0.6)
      );
    case 'gate':
      // Closed, then open: a step.
      return stroke(
        `M${P(0.04, 0.86)}L${P(0.36, 0.86)}L${P(0.36, 0.16)}L${P(0.64, 0.16)}L${P(0.64, 0.86)}L${P(0.96, 0.86)}`,
      );
    case 'graphicEq': {
      // Bands: bars of different heights.
      const hs = [0.5, 0.75, 0.9, 0.6, 0.35];
      return hs.map((h, i) => box(0.04 + i * 0.196, 0.96 - h, 0.13, h, 0.03)).join('');
    }
    case 'parametricEq':
      // A bell.
      return stroke(
        `M${P(0.02, 0.82)}L${P(0.22, 0.82)}C${P(0.38, 0.82)} ${P(0.4, 0.12)} ${P(0.5, 0.12)}` +
          `C${P(0.6, 0.12)} ${P(0.62, 0.82)} ${P(0.78, 0.82)}L${P(0.98, 0.82)}`,
      );
    case 'filter':
      // A low-pass response: flat, then rolling off.
      return stroke(
        `M${P(0.02, 0.3)}L${P(0.5, 0.3)}C${P(0.7, 0.3)} ${P(0.74, 0.5)} ${P(0.84, 0.92)}`,
      );
    case 'volume':
      // A volume taper.
      return poly([
        [0.04, 0.86],
        [0.96, 0.14],
        [0.96, 0.86],
      ]);
    case 'looper':
      // A loop: a ring with an arrow head on it.
      return (
        stroke(
          `M${P(0.82, 0.5)}C${P(0.82, 0.92)} ${P(0.18, 0.92)} ${P(0.18, 0.5)}` +
            `C${P(0.18, 0.12)} ${P(0.7, 0.08)} ${P(0.8, 0.32)}`,
        ) +
        poly([
          [0.62, 0.32],
          [0.98, 0.3],
          [0.86, 0.02],
        ])
      );
    case 'input':
      // An arrow into a port.
      return (
        box(0, 0.42, 0.5, 0.16) +
        poly([
          [0.44, 0.18],
          [0.78, 0.5],
          [0.44, 0.82],
        ]) +
        box(0.84, 0.08, 0.16, 0.84, 0.04)
      );
    case 'output':
      // A port with an arrow out of it.
      return (
        box(0, 0.08, 0.16, 0.84, 0.04) +
        box(0.22, 0.42, 0.44, 0.16) +
        poly([
          [0.62, 0.18],
          [0.98, 0.5],
          [0.62, 0.82],
        ])
      );
    case 'mixer':
      // Three faders.
      return (
        seg(0.2, 0.04, 0.2, 0.96, sw * 0.6) +
        seg(0.5, 0.04, 0.5, 0.96, sw * 0.6) +
        seg(0.8, 0.04, 0.8, 0.96, sw * 0.6) +
        box(0.08, 0.56, 0.24, 0.16, 0.04) +
        box(0.38, 0.22, 0.24, 0.16, 0.04) +
        box(0.68, 0.66, 0.24, 0.16, 0.04)
      );
    case 'synth':
      // A square wave.
      return stroke(
        `M${P(0.02, 0.78)}L${P(0.26, 0.78)}L${P(0.26, 0.22)}L${P(0.5, 0.22)}L${P(0.5, 0.78)}` +
          `L${P(0.74, 0.78)}L${P(0.74, 0.22)}L${P(0.98, 0.22)}`,
      );
    case 'voice':
      // Formants: three humps of falling height.
      return stroke(
        `M${P(0.02, 0.86)}Q${P(0.16, -0.2)} ${P(0.32, 0.86)}Q${P(0.48, 0.14)} ${P(0.64, 0.86)}` +
          `Q${P(0.8, 0.4)} ${P(0.98, 0.86)}`,
      );
    case 'enhancer':
      // A sparkle: a four-pointed star.
      return poly([
        [0.5, 0.02],
        [0.6, 0.4],
        [0.98, 0.5],
        [0.6, 0.6],
        [0.5, 0.98],
        [0.4, 0.6],
        [0.02, 0.5],
        [0.4, 0.4],
      ]);
    case 'ringMod':
      // Two rings, overlapping.
      return ring(0.34, 0.5, 0.3) + ring(0.66, 0.5, 0.3);
    case 'crossover':
      // One band in, split in two.
      return (
        seg(0.04, 0.5, 0.42, 0.5) +
        stroke(`M${P(0.42, 0.5)}L${P(0.66, 0.16)}L${P(0.96, 0.16)}`) +
        stroke(`M${P(0.42, 0.5)}L${P(0.66, 0.84)}L${P(0.96, 0.84)}`)
      );
    case 'send':
      // A loop back: two arrows round a block.
      return (
        stroke(`M${P(0.08, 0.3)}L${P(0.92, 0.3)}`) +
        poly([
          [0.72, 0.12],
          [0.98, 0.3],
          [0.72, 0.48],
        ]) +
        stroke(`M${P(0.92, 0.72)}L${P(0.08, 0.72)}`) +
        poly([
          [0.28, 0.54],
          [0.02, 0.72],
          [0.28, 0.9],
        ])
      );
    case 'generic':
      // A plain block.
      return outline(0.1, 0.1, 0.8, 0.8, 0.14) + box(0.34, 0.34, 0.32, 0.32, 0.06);
  }
}
