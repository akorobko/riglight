// Glyphs the font does not have, drawn as paths: arrows, transport symbols, the sharp sign, the
// undo arrow. Block-type icons are in block-icons.ts.
// Each takes a centre and a size (the height of the symbol) on the key canvas.

import { circle, num, path, polygon, rect, roundRect } from './svg.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** A solid triangle pointing in `direction`, `size` px from base to tip. */
export function triangle(
  cx: number,
  cy: number,
  size: number,
  direction: Direction,
  fill: string,
): string {
  const h = size / 2;
  const b = size * 0.62;
  const pts: Record<Direction, [number, number][]> = {
    up: [
      [cx, cy - h],
      [cx + b, cy + h],
      [cx - b, cy + h],
    ],
    down: [
      [cx - b, cy - h],
      [cx + b, cy - h],
      [cx, cy + h],
    ],
    left: [
      [cx - h, cy],
      [cx + h, cy - b],
      [cx + h, cy + b],
    ],
    right: [
      [cx - h, cy - b],
      [cx + h, cy],
      [cx - h, cy + b],
    ],
  };
  return path(polygon(pts[direction]), { fill });
}

export function recordDot(cx: number, cy: number, size: number, fill: string): string {
  return circle(cx, cy, size / 2, { fill });
}

export function playTriangle(cx: number, cy: number, size: number, fill: string): string {
  // Optically centred: a triangle's mass sits left of its bounding box centre.
  return triangle(cx + size * 0.06, cy, size * 0.9, 'right', fill);
}

export function stopSquare(cx: number, cy: number, size: number, fill: string): string {
  const s = size * 0.84;
  return path(roundRect({ x: cx - s / 2, y: cy - s / 2, w: s, h: s }, size * 0.08), { fill });
}

export function pauseBars(cx: number, cy: number, size: number, fill: string): string {
  const w = size * 0.3;
  const gap = size * 0.22;
  return (
    rect({ x: cx - gap / 2 - w, y: cy - size / 2, w, h: size }, { fill }, size * 0.06) +
    rect({ x: cx + gap / 2, y: cy - size / 2, w, h: size }, { fill }, size * 0.06)
  );
}

/** A filled status dot. */
export function dot(cx: number, cy: number, r: number, fill: string): string {
  return circle(cx, cy, r, { fill });
}

/**
 * The sharp sign (♯, not in the font): two upright strokes and two rising bars, `size` px high
 * and centred on (cx, cy).
 */
export function sharpSign(cx: number, cy: number, size: number, color: string): string {
  const w = size * 0.62;
  const t = Math.max(2, size * 0.13);
  const x1 = cx - w * 0.2;
  const x2 = cx + w * 0.2;
  const top = cy - size / 2;
  const bottom = cy + size / 2;
  const rise = size * 0.1;
  const bar = (y: number) =>
    path(
      polygon([
        [cx - w / 2, y + rise],
        [cx + w / 2, y - rise],
        [cx + w / 2, y - rise + t],
        [cx - w / 2, y + rise + t],
      ]),
      { fill: color },
    );
  return (
    rect({ x: x1 - t / 2, y: top + rise, w: t, h: size - rise }, { fill: color }) +
    rect({ x: x2 - t / 2, y: top, w: t, h: size - rise }, { fill: color }) +
    bar(cy - size * 0.2 - t / 2) +
    bar(cy + size * 0.2 - t / 2)
  );
}

/** An undo arrow: a hook bending back to the left with a head on its end. */
export function undoArrow(cx: number, cy: number, size: number, color: string): string {
  const s = size;
  const sw = Math.max(2.5, s * 0.14);
  const left = cx - s * 0.32;
  const top = cy - s * 0.22;
  const right = cx + s * 0.42;
  const bottom = cy + s * 0.42;
  const hook =
    `M${num(left + s * 0.1)} ${num(top)}L${num(cx + s * 0.05)} ${num(top)}` +
    `C${num(right)} ${num(top)} ${num(right)} ${num(bottom)} ${num(cx)} ${num(bottom)}` +
    `L${num(cx - s * 0.2)} ${num(bottom)}`;
  const head = s * 0.3;
  return (
    path(hook, { stroke: color, strokeWidth: sw }) +
    path(
      polygon([
        [left - s * 0.12, top],
        [left + head * 0.75, top - head * 0.62],
        [left + head * 0.75, top + head * 0.62],
      ]),
      { fill: color },
    )
  );
}
