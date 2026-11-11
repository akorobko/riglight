// Open Riglight key: the Riglight mark (a pick with three lights, as on the plugin icon) and the
// word RIGLIGHT; once the unit answers, its model underneath. A tap opens the Riglight profile
// for the deck, from any other profile.

import { background, CANVAS, look } from '../parts.ts';
import { circle, path } from '../svg.ts';
import { fittedText } from '../text.ts';
import type { Theme } from '../theme.ts';

export interface LauncherKey {
  readonly kind: 'launcher';
  /** The unit's model, e.g. "Axe-Fx III"; left out until it has answered. */
  readonly device?: string | undefined;
}

const CENTER = CANVAS / 2;
const WIDTH = CANVAS - 14;

/** A guitar pick pointing down, `w` wide, top-left at (x, y): the plugin icon's outline. */
function pick(x: number, y: number, w: number): string {
  const p = (px: number, py: number) =>
    `${String(x + (px * w) / 100)} ${String(y + (py * w) / 100)}`;
  return `M${p(50, 8)}C${p(80, 8)} ${p(94, 20)} ${p(94, 38)}C${p(94, 62)} ${p(68, 84)} ${p(50, 94)}C${p(32, 84)} ${p(6, 62)} ${p(6, 38)}C${p(6, 20)} ${p(20, 8)} ${p(50, 8)}Z`;
}

export function renderLauncher(theme: Theme, k: LauncherKey): string {
  const l = look(theme, {});
  const t = theme.type;
  const device = (k.device ?? '').trim();
  const w = device === '' ? 84 : 76;
  const top = device === '' ? 4 : 0;
  let out = background(theme, l);
  out += path(pick(CENTER - w / 2, top, w), {
    fill: theme.line,
    stroke: theme.accent.beat,
    strokeWidth: 5,
  });
  const lightY = top + w * 0.38;
  for (const [i, dx] of [-0.18, 0, 0.18].entries()) {
    out += circle(CENTER + dx * w, lightY, w * 0.065, {
      fill: i === 1 ? theme.accent.beat : l.text,
    });
  }
  out += fittedText('RIGLIGHT', {
    face: 'bold',
    sizes: [t.medium + 4, t.medium],
    maxWidth: WIDTH,
    x: CENTER,
    y: device === '' ? 126 : 108,
    anchor: 'middle',
    fill: l.text,
  }).svg;
  if (device !== '') {
    out += fittedText(device, {
      face: 'bold',
      sizes: [t.small],
      maxWidth: WIDTH,
      x: CENTER,
      y: 134,
      anchor: 'middle',
      fill: l.subtext,
    }).svg;
  }
  return out;
}
