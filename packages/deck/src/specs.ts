// Key specs: what a key is, independent of how it got onto the deck. A standalone action
// dropped onto any page gets its spec from its own settings (specFromAction); a Riglight Slot
// gets its spec from the layout (layout.ts). Both share the controllers (controllers.ts).
// Specs are plain JSON, so a layout can be stored in the global settings later (M5's layout
// builder).

import type { LooperButton } from '@riglight/render';
import type { ActionKind } from './actions.ts';
import type { JsonObject, JsonValue } from './settings.ts';

export type Direction = 'prev' | 'next';

/**
 * Which block a key controls: a fixed block ID (e.g. 58, Amp 1), or a place in the loaded
 * preset's chain (from 0), whatever block is there.
 */
export type BlockRef = { readonly id: number } | { readonly chain: number };

/** The rows a page can bank through: the unit's presets, the loaded preset's blocks, scenes. */
export type BankRow = 'presets' | 'blocks' | 'scenes';

export const BANK_ROWS: readonly BankRow[] = ['presets', 'blocks', 'scenes'];

/** One key of the block detail overlay (detail.ts). */
export type DetailControl = 'block' | 'channel' | 'back';

export type KeySpec =
  | { readonly type: 'empty' }
  /** A fixed preset (0-based, as the unit counts); undefined: the loaded one. */
  | { readonly type: 'preset'; readonly preset?: number | undefined }
  | { readonly type: 'presetStep'; readonly direction: 'up' | 'down' }
  /** Scene 1 to 8. */
  | { readonly type: 'scene'; readonly n: number }
  | { readonly type: 'block'; readonly block: BlockRef }
  /** Picks channel 0-3 (A to D) of a block; undefined: steps to the next one. */
  | {
      readonly type: 'blockChannel';
      readonly block: BlockRef;
      readonly channel?: number | undefined;
    }
  | { readonly type: 'tuner' }
  | { readonly type: 'tempo' }
  | { readonly type: 'looper'; readonly button: LooperButton }
  | { readonly type: 'status' }
  /** Opens the Riglight profile of the key's device. */
  | { readonly type: 'open' }
  // Layout keys (layout.ts):
  /** The n-th key (from 0) of the page's bank of a row: a preset, a block or a scene. */
  | { readonly type: 'slot'; readonly row: BankRow; readonly n: number }
  /** Moves the page's bank of a row: tap to the next bank, hold to the previous one. */
  | { readonly type: 'bank'; readonly row: BankRow }
  /** Goes to page `to`, else the next page; a long press leaves the Riglight profile. */
  | { readonly type: 'page'; readonly to?: number | undefined }
  /** A key of the block detail overlay. */
  | {
      readonly type: 'detail';
      readonly control: DetailControl;
      readonly channel?: number | undefined;
    };

export type SpecType = KeySpec['type'];

export const EMPTY: KeySpec = { type: 'empty' };

export const LOOPER_BUTTONS: readonly LooperButton[] = [
  'record',
  'play',
  'undo',
  'once',
  'reverse',
  'half',
];

// --- action settings ----------------------------------------------------------------------

function int(v: JsonValue | undefined, min: number, max: number): number | undefined {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

function oneOf<T extends string>(v: JsonValue | undefined, options: readonly T[]): T | undefined {
  return typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : undefined;
}

/** "A" to "D", or 0 to 3. */
function channelFrom(v: JsonValue | undefined): number | undefined {
  if (typeof v === 'string' && /^[A-Da-d]$/.test(v)) return v.toUpperCase().charCodeAt(0) - 65;
  return int(v, 0, 3);
}

/** `block` (a block ID) wins over `position` (1-based place in the chain, default 1). */
function blockFrom(settings: JsonObject): BlockRef {
  const id = int(settings.block, 0, 255);
  if (id !== undefined) return { id };
  return { chain: (int(settings.position, 1, 64) ?? 1) - 1 };
}

/**
 * The spec of a standalone action from its settings. Settings come from the Property
 * Inspector (M5) or a profile; missing or unusable values fall back to defaults, so an action
 * that was just dropped onto a key does something sensible.
 *
 * | Action          | Settings (default)                                                   |
 * | --------------- | -------------------------------------------------------------------- |
 * | Preset          | `preset` 0-1023 (none: the loaded preset)                            |
 * | Preset Up/Down  | `direction` up or down (up)                                          |
 * | Scene           | `scene` 1-8 (1)                                                      |
 * | Block           | `block` a block ID, or `position` in the preset's chain (1)          |
 * | Block Channel   | as Block, and `channel` A-D (none: the next channel)                 |
 * | Looper          | `button` record, play, undo, once, reverse, half (record)            |
 */
export function specFromAction(kind: ActionKind, settings: JsonObject): KeySpec {
  switch (kind) {
    case 'preset':
      return { type: 'preset', preset: int(settings.preset, 0, 1023) };
    case 'preset-step':
      return {
        type: 'presetStep',
        direction: oneOf(settings.direction, ['up', 'down'] as const) ?? 'up',
      };
    case 'scene':
      return { type: 'scene', n: int(settings.scene, 1, 8) ?? 1 };
    case 'block':
      return { type: 'block', block: blockFrom(settings) };
    case 'block-channel':
      return {
        type: 'blockChannel',
        block: blockFrom(settings),
        channel: channelFrom(settings.channel),
      };
    case 'tuner':
      return { type: 'tuner' };
    case 'tempo':
      return { type: 'tempo' };
    case 'looper':
      return { type: 'looper', button: oneOf(settings.button, LOOPER_BUTTONS) ?? 'record' };
    case 'status':
      return { type: 'status' };
    case 'open':
      return { type: 'open' };
    case 'slot':
    case 'test-image':
      // Not specs of their own: the runtime resolves these.
      return EMPTY;
  }
}
