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
  | ({ readonly type: 'preset'; readonly preset?: number | undefined } & Custom)
  | { readonly type: 'presetStep'; readonly direction: 'up' | 'down' }
  /** Scene 1 to 8. */
  | ({ readonly type: 'scene'; readonly n: number } & Custom)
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
  /** Sends a MIDI message to other gear, or to the unit (`port` undefined). */
  | ({ readonly type: 'midi' } & MidiSend & Custom)
  // Layout keys (layout.ts):
  /** The n-th key (from 0) of the page's bank of a row: a preset, a block or a scene. */
  | { readonly type: 'slot'; readonly row: BankRow; readonly n: number }
  /** Moves the page's bank of a row: tap to the next bank, hold to the previous one. */
  | { readonly type: 'bank'; readonly row: BankRow }
  /**
   * Goes to page `to` (from 0), the Home page, the previous page, else the next page; a long
   * press goes back a page, or leaves the Riglight profile from the first page.
   */
  | { readonly type: 'page'; readonly to?: PageTarget | undefined }
  /** A key of the block detail overlay. */
  | {
      readonly type: 'detail';
      readonly control: DetailControl;
      readonly channel?: number | undefined;
    };

/**
 * What a person may change about how a key or a block looks: its name (PEQ 2 shown as "Cut")
 * and its colour, in place of the block category's, the preset blue or the scene green. Preset
 * and scene keys keep theirs per key; blocks keep theirs in the global settings (`blocks`), so
 * every key that shows the block uses them.
 */
export interface Custom {
  readonly label?: string | undefined;
  /** "#rrggbb". */
  readonly color?: string | undefined;
}

/** What a MIDI message key sends. */
export type MidiMessageKind = 'pc' | 'cc' | 'toggle';

export const MIDI_MESSAGE_KINDS: readonly MidiMessageKind[] = ['pc', 'cc', 'toggle'];

/**
 * A MIDI message key's message: a program change (`number` the program), a control change
 * (`number` the controller, `value` its value), or a control change that toggles, `value` on
 * and `off` off. Numbers are 0 to 127 as they go out; `channel` is 1 to 16.
 */
export interface MidiSend {
  /** An output port by name; undefined: the unit's own port. */
  readonly port?: string | undefined;
  readonly channel: number;
  readonly message: MidiMessageKind;
  readonly number: number;
  readonly value: number;
  readonly off: number;
}

export const MIDI_DEFAULTS: Omit<MidiSend, 'port'> = {
  channel: 1,
  message: 'pc',
  number: 0,
  value: 127,
  off: 0,
};

/** The longest custom name a key takes. */
export const LABEL_MAX = 16;

/** The key types that take a name and colour of their own (blocks: see `blocks` in settings). */
export const CUSTOM_TYPES = ['preset', 'scene', 'midi'] as const;

/** The custom name and colour of a spec, if it has any. */
export function customOf(spec: KeySpec): Custom {
  if (!(CUSTOM_TYPES as readonly string[]).includes(spec.type)) return {};
  const { label, color } = spec as Custom;
  return {
    ...(label === undefined ? {} : { label }),
    ...(color === undefined ? {} : { color }),
  };
}

/** A usable custom name: trimmed, at most LABEL_MAX characters; undefined when empty. */
export function cleanLabel(v: JsonValue | undefined): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(/\s+/g, ' ').slice(0, LABEL_MAX).trim();
  return s === '' ? undefined : s;
}

/** "#rrggbb" in lower case; undefined when it is not a colour. */
export function cleanColor(v: JsonValue | undefined): string | undefined {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim())
    ? v.trim().toLowerCase()
    : undefined;
}

function customFrom(v: JsonObject): Custom {
  const label = cleanLabel(v.label);
  const color = cleanColor(v.color);
  return {
    ...(label === undefined ? {} : { label }),
    ...(color === undefined ? {} : { color }),
  };
}

/** Where a page key goes: a page (from 0), the layout's Home page or the previous page. */
export type PageTarget = number | 'home' | 'previous';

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
 * | Page            | `go` next, previous, home, or a page number from 1 (next)            |
 * | MIDI Message    | `port` (the unit's), `channel` 1-16 (1), `message` pc, cc, toggle    |
 * |                 | (pc), `number` 0-127 (0), `value` 0-127 (127), `off` 0-127 (0)       |
 *
 * Preset, Scene and MIDI Message also take `label` (a name of their own) and `color` ("#rrggbb").
 */
export function specFromAction(kind: ActionKind, settings: JsonObject): KeySpec {
  switch (kind) {
    case 'preset':
      return { type: 'preset', preset: int(settings.preset, 0, 1023), ...customFrom(settings) };
    case 'preset-step':
      return {
        type: 'presetStep',
        direction: oneOf(settings.direction, ['up', 'down'] as const) ?? 'up',
      };
    case 'scene':
      return { type: 'scene', n: int(settings.scene, 1, 8) ?? 1, ...customFrom(settings) };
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
    case 'midi':
      return { type: 'midi', ...midiFrom(settings), ...customFrom(settings) };
    case 'page': {
      const go = settings.go;
      if (go === 'home' || go === 'previous') return { type: 'page', to: go };
      const n = int(go, 1, 64);
      return n === undefined ? { type: 'page' } : { type: 'page', to: n - 1 };
    }
    case 'slot':
    case 'test-image':
      // Not specs of their own: the runtime resolves these.
      return EMPTY;
  }
}

/** A port name as settings give it; undefined: none (the unit's port). */
function portName(v: JsonValue | undefined): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().slice(0, 128);
  return s === '' ? undefined : s;
}

/** A MIDI message from settings or a layout: unusable values fall back to the defaults. */
function midiFrom(v: JsonObject): MidiSend {
  const port = portName(v.port);
  return {
    ...(port === undefined ? {} : { port }),
    channel: int(v.channel, 1, 16) ?? MIDI_DEFAULTS.channel,
    message: oneOf(v.message, MIDI_MESSAGE_KINDS) ?? MIDI_DEFAULTS.message,
    number: int(v.number, 0, 127) ?? MIDI_DEFAULTS.number,
    value: int(v.value, 0, 127) ?? MIDI_DEFAULTS.value,
    off: int(v.off, 0, 127) ?? MIDI_DEFAULTS.off,
  };
}

// --- specs stored in a layout -------------------------------------------------------------

const isObj = (v: JsonValue | undefined): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function blockRef(v: JsonValue | undefined): BlockRef | undefined {
  if (!isObj(v)) return undefined;
  const id = int(v.id, 0, 255);
  if (id !== undefined) return { id };
  const chain = int(v.chain, 0, 63);
  return chain === undefined ? undefined : { chain };
}

/**
 * A key spec as a layout in the global settings stores it (the layout builder writes them);
 * undefined when it is not one a layout may have. Optional fields that are out of range are
 * left out, so the key falls back to its default.
 */
export function readSpec(v: JsonValue | undefined): KeySpec | undefined {
  if (!isObj(v)) return undefined;
  switch (v.type) {
    case 'empty':
    case 'tuner':
    case 'tempo':
    case 'status':
      return { type: v.type };
    case 'preset': {
      const preset = int(v.preset, 0, 1023);
      return preset === undefined
        ? { type: 'preset', ...customFrom(v) }
        : { type: 'preset', preset, ...customFrom(v) };
    }
    case 'presetStep': {
      const direction = oneOf(v.direction, ['up', 'down'] as const);
      return direction && { type: 'presetStep', direction };
    }
    case 'scene': {
      const n = int(v.n, 1, 8);
      return n === undefined ? undefined : { type: 'scene', n, ...customFrom(v) };
    }
    case 'block': {
      const block = blockRef(v.block);
      return block && { type: 'block', block };
    }
    case 'blockChannel': {
      const block = blockRef(v.block);
      if (!block) return undefined;
      const channel = int(v.channel, 0, 3);
      return channel === undefined
        ? { type: 'blockChannel', block }
        : { type: 'blockChannel', block, channel };
    }
    case 'looper': {
      const button = oneOf(v.button, LOOPER_BUTTONS);
      return button && { type: 'looper', button };
    }
    case 'slot': {
      const row = oneOf(v.row, BANK_ROWS);
      const n = int(v.n, 0, 1023);
      return row && n !== undefined ? { type: 'slot', row, n } : undefined;
    }
    case 'bank': {
      const row = oneOf(v.row, BANK_ROWS);
      return row && { type: 'bank', row };
    }
    case 'midi':
      return { type: 'midi', ...midiFrom(v), ...customFrom(v) };
    case 'page': {
      if (v.to === 'home' || v.to === 'previous') return { type: 'page', to: v.to };
      const to = int(v.to, 0, 63);
      return to === undefined ? { type: 'page' } : { type: 'page', to };
    }
    default:
      return undefined;
  }
}
