// What the store holds: one entry per target. A target names one value the unit reports
// (docs/protocol/axe-fx-sysex.md, section 3); renderers and controllers address values by it.

/**
 * - preset: the current preset's number (0-based) and name.
 * - storedPresetName: another preset's name, read by number (the preset browser).
 * - scene: the current scene, 0 to 7; sceneName: each scene's name.
 * - block: one block of the current preset, from the status dump or a per-block query.
 *   `channels` is how many channels the block has; it is never written.
 * - tempo: BPM. looper: the state bits of function 0F.
 * - firmware: "33.01".
 */
export type Target =
  | { readonly scope: 'preset'; readonly field: 'number' | 'name' }
  | { readonly scope: 'storedPresetName'; readonly preset: number }
  | { readonly scope: 'scene' }
  | { readonly scope: 'sceneName'; readonly scene: number }
  | {
      readonly scope: 'block';
      readonly block: number;
      readonly field: 'bypassed' | 'channel' | 'channels';
    }
  | { readonly scope: 'tempo' }
  | { readonly scope: 'looper' }
  | { readonly scope: 'firmware' };

export type Value = number | string | boolean;

/** A target as a string, unique per target. */
export type Key = string;

export function keyOf(t: Target): Key {
  switch (t.scope) {
    case 'preset':
      return `preset/${t.field}`;
    case 'storedPresetName':
      return `storedPresetName/${String(t.preset)}`;
    case 'sceneName':
      return `sceneName/${String(t.scene)}`;
    case 'block':
      return `block/${String(t.block)}/${t.field}`;
    case 'scene':
    case 'tempo':
    case 'looper':
    case 'firmware':
      return t.scope;
  }
}

/** Shorthands, so callers don't spell target objects out. */
export const T = {
  presetNumber: { scope: 'preset', field: 'number' },
  presetName: { scope: 'preset', field: 'name' },
  storedPresetName: (preset: number): Target => ({ scope: 'storedPresetName', preset }),
  scene: { scope: 'scene' },
  sceneName: (scene: number): Target => ({ scope: 'sceneName', scene }),
  bypassed: (block: number): Target => ({ scope: 'block', block, field: 'bypassed' }),
  channel: (block: number): Target => ({ scope: 'block', block, field: 'channel' }),
  channels: (block: number): Target => ({ scope: 'block', block, field: 'channels' }),
  tempo: { scope: 'tempo' },
  looper: { scope: 'looper' },
  firmware: { scope: 'firmware' },
} as const satisfies Record<string, Target | ((n: number) => Target)>;
