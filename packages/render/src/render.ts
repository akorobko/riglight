// The renderer entry point: a key's view model, a theme and an output size in, SVG out.
//
// Every key is drawn on a 144 x 144 content canvas inside a margin (BLEED) that keeps the
// plain background, and the whole key is scaled to `size`: 72 on the 15- and 6-key models and
// the Neo, 96 on an XL, 144 for high-resolution images. The margin keeps text and colour off
// the edge of the display, which the keycap bends. Pure: same input, same string.

import {
  renderBlock,
  renderBlockChannel,
  type BlockChannelKey,
  type BlockKey,
} from './keys/block.ts';
import { renderLauncher, type LauncherKey } from './keys/launcher.ts';
import { renderLooper, type LooperKey } from './keys/looper.ts';
import { renderMidi, type MidiKey } from './keys/midi.ts';
import { renderBank, renderPage, type BankKey, type PageKey } from './keys/nav.ts';
import {
  renderPreset,
  renderPresetStep,
  type PresetKey,
  type PresetStepKey,
} from './keys/preset.ts';
import { renderScene, type SceneKey } from './keys/scene.ts';
import { renderStatus, type StatusKey } from './keys/status.ts';
import { renderTempo, type TempoKey } from './keys/tempo.ts';
import { renderTuner, type TunerKey } from './keys/tuner.ts';
import { BLEED, CANVAS } from './parts.ts';
import { document } from './svg.ts';
import { DARK, type Theme } from './theme.ts';

/** Everything a key can show. */
export type KeyView =
  | PresetKey
  | PresetStepKey
  | SceneKey
  | BlockKey
  | BlockChannelKey
  | TunerKey
  | TempoKey
  | LooperKey
  | StatusKey
  | LauncherKey
  | BankKey
  | PageKey
  | MidiKey;

export type KeyKind = KeyView['kind'];

/** Key image sizes in px: 72 (15-key, 6-key, Neo), 96 (XL), 144 (high resolution). */
export const KEY_SIZES = [72, 96, 144] as const;

/**
 * Below this output size small text grows (`compactType`): at 72 px the regular 15 px of the
 * canvas would be 7.5 px on the key, too small to read.
 */
export const COMPACT_BELOW = 90;

/** The theme as drawn at `size`: compact keys get the theme's larger small text. */
export function themeFor(theme: Theme, size: number): Theme {
  return size < COMPACT_BELOW
    ? { ...theme, type: { ...theme.type, small: theme.type.compactSmall } }
    : theme;
}

/**
 * A key as SVG, `size` px wide. `keySize` is the key's size on the device, which picks the
 * compact type below 90 px; it defaults to `size`, and differs only for an image drawn at
 * more pixels than the key has (a 144 px PNG of a 72 px key).
 */
export function renderKey(
  view: KeyView,
  theme: Theme = DARK,
  size = CANVAS,
  keySize = size,
): string {
  return document(draw(view, themeFor(theme, keySize)), size, CANVAS, BLEED);
}

function draw(view: KeyView, theme: Theme): string {
  switch (view.kind) {
    case 'preset':
      return renderPreset(theme, view);
    case 'presetStep':
      return renderPresetStep(theme, view);
    case 'scene':
      return renderScene(theme, view);
    case 'block':
      return renderBlock(theme, view);
    case 'blockChannel':
      return renderBlockChannel(theme, view);
    case 'tuner':
      return renderTuner(theme, view);
    case 'tempo':
      return renderTempo(theme, view);
    case 'looper':
      return renderLooper(theme, view);
    case 'status':
      return renderStatus(theme, view);
    case 'launcher':
      return renderLauncher(theme, view);
    case 'bank':
      return renderBank(theme, view);
    case 'page':
      return renderPage(theme, view);
    case 'midi':
      return renderMidi(theme, view);
  }
}

/** A data URL for an SVG, e.g. for the Stream Deck `setImage` call. */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`;
}
