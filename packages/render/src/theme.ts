// Theme tokens: every colour and type size a key uses. Sizes are on the 144 x 144 key canvas;
// a Stream Deck XL shows keys at 96 px (two thirds of that), the 15- and 6-key models and the
// Neo at 72 px (half), and the high-resolution images are 144 px.
//
// Colour language: an engaged block lights its pad in its category's colour, a bypassed one
// stays dark; the loaded preset is blue, the active scene green; the tuner goes green in tune,
// amber close and red far off; record is red, play green, overdub amber. Every state also has
// a shape (the lamp filled or outlined, chips filled or outlined, the dashed pending frame), so
// colour is never the only cue.

import type { Hex } from './color.ts';

export interface StateTokens {
  /** Key background. */
  readonly background: Hex;
  /** Main text (names, values). */
  readonly text: Hex;
  /** Secondary text (labels, captions, units). */
  readonly subtext: Hex;
}

/** What a block does, for its colour. Block types map to these in keys/block.ts. */
export type BlockCategory =
  | 'amp'
  | 'drive'
  | 'cab'
  | 'dynamics'
  | 'eq'
  | 'modulation'
  | 'pitch'
  | 'delay'
  | 'reverb'
  | 'looper'
  | 'utility';

export interface Theme {
  readonly name: string;
  readonly normal: StateTokens;
  /** The unit is not reachable: everything grey. */
  readonly offline: StateTokens & { readonly hatch: Hex };
  /** Lit key text on a tinted pad. */
  readonly lit: StateTokens & { readonly frame: Hex };
  /** Lines and outlines on a normal key (off lamps, separators, outlined chips). */
  readonly line: Hex;
  readonly accent: {
    /** The loaded preset. */
    readonly preset: Hex;
    /** The active scene. */
    readonly scene: Hex;
    /** Tempo beat flash. */
    readonly beat: Hex;
    readonly record: Hex;
    readonly play: Hex;
    readonly overdub: Hex;
    /** Looper modes (once, reverse, half speed) and other plain switches. */
    readonly active: Hex;
    readonly activeInk: Hex;
    readonly pending: Hex;
  };
  readonly tuner: {
    readonly inTune: Hex;
    readonly close: Hex;
    readonly far: Hex;
    /** |cents| at or below this is in tune; at or below `closeCents` is close. */
    readonly inTuneCents: number;
    readonly closeCents: number;
    /** The scale's ends, ± cents. */
    readonly rangeCents: number;
  };
  readonly link: { readonly live: Hex; readonly busy: Hex; readonly lost: Hex; readonly idle: Hex };
  readonly blocks: Readonly<Record<BlockCategory, Hex>>;
  /** Type scale: at most these sizes on a key. */
  readonly type: {
    readonly small: number;
    /** `small` on keys drawn below 90 px (render.ts themeFor): 12 px on a 72 px key. */
    readonly compactSmall: number;
    readonly medium: number;
    readonly large: number;
    readonly display: number;
  };
  /**
   * Lit keys fill with their colour at full strength, as dark as white text needs, and unlit
   * keys keep a faint tint of theirs (the Colourful theme). Otherwise a lit key shows a dark
   * tint of its colour and an unlit one the plain background.
   */
  readonly vivid?: boolean;
  /** Pending frame width and dash, in px. */
  readonly frame: {
    readonly pending: number;
    readonly dash: readonly number[];
  };
}

const DARK_BG: Hex = '#16181c';

export const DARK: Theme = {
  name: 'dark',
  normal: { background: DARK_BG, text: '#f2f4f7', subtext: '#b8bfc9' },
  offline: { background: '#111215', text: '#737a84', subtext: '#646a74', hatch: '#1a1c20' },
  lit: { background: '#22405f', text: '#ffffff', subtext: '#c9ddf5', frame: '#4ea1ff' },
  line: '#3a3f47',
  accent: {
    preset: '#4ea1ff',
    scene: '#3ddc84',
    beat: '#ff9a1f',
    record: '#ff3b3b',
    play: '#3ddc84',
    overdub: '#f0b429',
    active: '#4ea1ff',
    activeInk: '#04172b',
    pending: '#a6aeba',
  },
  tuner: {
    inTune: '#3ddc84',
    close: '#f0b429',
    far: '#ff4d4d',
    inTuneCents: 3,
    closeCents: 15,
    rangeCents: 50,
  },
  link: { live: '#3ddc84', busy: '#f0b429', lost: '#ff4d4d', idle: '#5a6069' },
  blocks: {
    amp: '#ff6a3d',
    drive: '#f0b429',
    cab: '#c9925e',
    dynamics: '#a3d63f',
    eq: '#3ddc84',
    modulation: '#b07cff',
    pitch: '#ff6fae',
    delay: '#3c8cff',
    reverb: '#2ccfd3',
    looper: '#ff3b3b',
    utility: '#9aa4b1',
  },
  type: { small: 20, compactSmall: 24, medium: 24, large: 36, display: 52 },
  frame: { pending: 3, dash: [9, 6] },
};

/** Black background, white text, stronger accents and a thicker pending frame. */
export const HIGH_CONTRAST: Theme = {
  ...DARK,
  name: 'high-contrast',
  normal: { background: '#000000', text: '#ffffff', subtext: '#d0d4da' },
  offline: { background: '#000000', text: '#80868f', subtext: '#6b7079', hatch: '#202226' },
  lit: { background: '#0b3d75', text: '#ffffff', subtext: '#ffffff', frame: '#8cc4ff' },
  line: '#8a919b',
  accent: { ...DARK.accent, pending: '#ffffff' },
  frame: { pending: 4, dash: [10, 6] },
};

/**
 * Colourful: lit keys in their full colour (as dark as it takes for white text at 4.5:1 or
 * better), unlit keys with a faint tint of theirs, brighter accents.
 */
export const COLOURFUL: Theme = {
  ...DARK,
  name: 'colourful',
  normal: { background: '#101216', text: '#ffffff', subtext: '#c3cad4' },
  accent: { ...DARK.accent, preset: '#3d8bff', scene: '#22c55e' },
  blocks: {
    amp: '#ff5a2e',
    drive: '#ffb020',
    cab: '#d2955a',
    dynamics: '#9bd12b',
    eq: '#20d07a',
    modulation: '#a66bff',
    pitch: '#ff4fa3',
    delay: '#3d8bff',
    reverb: '#14c8d0',
    looper: '#ff3b3b',
    utility: '#9aa4b1',
  },
  vivid: true,
};

export const THEMES: Readonly<Record<string, Theme>> = {
  [DARK.name]: DARK,
  [HIGH_CONTRAST.name]: HIGH_CONTRAST,
  [COLOURFUL.name]: COLOURFUL,
};
