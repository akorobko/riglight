// Global settings: what the plugin keeps in the Stream Deck app's global settings, with a
// version number and migrations, so a settings object written by any earlier build can be read
// (the pattern comes from Faderlight).
//
// readGlobalSettings() never throws. Whatever it gets (nothing, an old version, a damaged object),
// it returns complete settings: known fields are checked and clamped, missing ones take their
// defaults, and `changed` says whether the result should be written back. Settings from a newer
// build are read as far as they go but never written back, so a downgrade cannot destroy them.

import { gridOf, readLayout, type Layout } from './layout.ts';
import { cleanColor, cleanLabel } from './specs.ts';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = Record<string, JsonValue>;

/** The current settings version. Bump it with a migration in MIGRATIONS. */
export const SETTINGS_VERSION = 1;

/**
 * How the plugin learns about changes made on the unit (docs/design/02-architecture.md,
 * "Updates"): Auto switches between the two on its own.
 */
export type UpdatesSetting = 'auto' | 'polling' | 'realtime';

export const UPDATES_SETTINGS: readonly UpdatesSetting[] = ['auto', 'polling', 'realtime'];

export interface ConnectionSettings {
  /** Output port name; undefined: the unit's USB port, found by name. */
  readonly output?: string | undefined;
  /** Input port name for replies; undefined: the unit's USB port. */
  readonly input?: string | undefined;
  /** A MIDI interface input wired to the unit's 5-pin MIDI Out; undefined: none. */
  readonly pushInput?: string | undefined;
  /** The unit's MIDI channel for preset select, 1 to 16 (default 1). */
  readonly midiChannel: number;
  readonly updates: UpdatesSetting;
}

export interface GestureSettings {
  /** Held this long, a press is a long press (default 450 ms). */
  readonly longPressMs: number;
  /** A second press this soon after a tap is a double tap (default 250 ms). */
  readonly doubleTapMs: number;
  /** Held step keys start repeating after this long (default 400 ms)... */
  readonly repeatDelayMs: number;
  /** ...and then step every this many ms (default 100 ms). */
  readonly repeatIntervalMs: number;
}

/**
 * Images per second one key may get at most. Elgato's plugin guidelines keep programmatic key
 * updates to 10 per second (https://docs.elgato.com/guidelines/stream-deck/plugins), so no
 * setting goes above it.
 */
export const MAX_KEY_FPS = 10;

export interface FrameSettings {
  /** Key images sent per second, all keys together (default 120). */
  readonly budgetPerSecond: number;
  /** Images per second for one key at most (default and limit MAX_KEY_FPS). */
  readonly maxKeyFps: number;
  /** Tuner and beat refresh rate (default 10; 0 draws them only when something else changes). */
  readonly liveFps: number;
}

export interface DetailSettings {
  /** The block detail overlay closes after this long without a key press (default 20 s, 0 = never). */
  readonly timeoutSec: number;
}

export type ThemeName = 'dark' | 'high-contrast' | 'colourful';

export interface GlobalSettings {
  readonly version: typeof SETTINGS_VERSION;
  readonly connection: ConnectionSettings;
  readonly gestures: GestureSettings;
  readonly frames: FrameSettings;
  readonly detail: DetailSettings;
  readonly theme: ThemeName;
  /**
   * Layouts made in the layout builder, by deck size ("8x4"); a size without one uses the
   * built-in layout (layout.ts).
   */
  readonly layouts: Readonly<Record<string, Layout>>;
  /**
   * Names and colours given to blocks, by block ID ("58": Amp 1): every key that shows the
   * block uses them, on every page and in every preset.
   */
  readonly blocks: Readonly<Record<string, BlockLook>>;
}

/** A block's own name and colour; a field left out keeps the block's. */
export interface BlockLook {
  readonly label?: string | undefined;
  /** "#rrggbb". */
  readonly color?: string | undefined;
}

/** The name and colour given to a block, if any. */
export function blockLook(settings: GlobalSettings, id: number): BlockLook {
  return settings.blocks[String(id)] ?? {};
}

/** The settings with a block's name and colour changed; an empty look removes the entry. */
export function withBlockLook(
  settings: GlobalSettings,
  id: number,
  look: BlockLook,
): GlobalSettings {
  const label = cleanLabel(look.label);
  const color = cleanColor(look.color);
  const blocks = Object.fromEntries(
    Object.entries(settings.blocks).filter(([k]) => k !== String(id)),
  );
  if (label !== undefined || color !== undefined) {
    blocks[String(id)] = {
      ...(label === undefined ? {} : { label }),
      ...(color === undefined ? {} : { color }),
    };
  }
  return { ...settings, blocks };
}

export const DEFAULT_SETTINGS: GlobalSettings = {
  version: SETTINGS_VERSION,
  connection: { midiChannel: 1, updates: 'auto' },
  gestures: { longPressMs: 450, doubleTapMs: 250, repeatDelayMs: 400, repeatIntervalMs: 100 },
  frames: { budgetPerSecond: 120, maxKeyFps: MAX_KEY_FPS, liveFps: MAX_KEY_FPS },
  detail: { timeoutSec: 20 },
  theme: 'dark',
  layouts: {},
  blocks: {},
};

export interface ReadSettings {
  readonly settings: GlobalSettings;
  /** The stored object differs from `settings`: write `settings` back. */
  readonly changed: boolean;
  /** Written by a newer build: use, but do not write back. */
  readonly newer: boolean;
  /** Fields that were missing a valid value, e.g. "gestures.longPressMs: 5 is below 200". */
  readonly problems: readonly string[];
}

/**
 * Migrations, by the version they upgrade from. Each takes the stored object of that version
 * and returns one of the next version; field checks run after the last one.
 */
const MIGRATIONS: Readonly<Record<number, (stored: JsonObject) => JsonObject>> = {
  // Version 0: anything stored before settings had a version (the M0 spike stored nothing).
  0: (stored) => ({ ...stored, version: 1 }),
};

const isObject = (v: unknown): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads stored global settings of any version into current, complete settings. */
export function readGlobalSettings(stored: unknown): ReadSettings {
  const problems: string[] = [];
  let data: JsonObject = isObject(stored) ? stored : {};
  if (!isObject(stored) && stored !== undefined && stored !== null) {
    problems.push('settings: not an object, using defaults');
  }
  const rawVersion = data.version;
  let version =
    typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 0
      ? rawVersion
      : 0;
  const newer = version > SETTINGS_VERSION;
  while (version < SETTINGS_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new Error(`no settings migration from version ${String(version)}`);
    data = migrate(data);
    version++;
  }

  const read = new Reader(data, problems);
  const d = DEFAULT_SETTINGS;
  const settings: GlobalSettings = {
    version: SETTINGS_VERSION,
    connection: {
      ...read.port('connection.output'),
      ...read.port('connection.input'),
      ...read.port('connection.pushInput'),
      midiChannel: read.int('connection.midiChannel', d.connection.midiChannel, 1, 16),
      updates: read.choice('connection.updates', d.connection.updates, UPDATES_SETTINGS),
    },
    gestures: {
      longPressMs: read.int('gestures.longPressMs', d.gestures.longPressMs, 200, 2000),
      doubleTapMs: read.int('gestures.doubleTapMs', d.gestures.doubleTapMs, 100, 600),
      repeatDelayMs: read.int('gestures.repeatDelayMs', d.gestures.repeatDelayMs, 150, 1500),
      repeatIntervalMs: read.int('gestures.repeatIntervalMs', d.gestures.repeatIntervalMs, 30, 500),
    },
    frames: {
      budgetPerSecond: read.int('frames.budgetPerSecond', d.frames.budgetPerSecond, 10, 500),
      maxKeyFps: read.int('frames.maxKeyFps', d.frames.maxKeyFps, 1, MAX_KEY_FPS),
      liveFps: read.int('frames.liveFps', d.frames.liveFps, 0, MAX_KEY_FPS),
    },
    detail: {
      timeoutSec: read.int('detail.timeoutSec', d.detail.timeoutSec, 0, 600),
    },
    theme: read.choice('theme', d.theme, ['dark', 'high-contrast', 'colourful'] as const),
    layouts: readLayouts(data.layouts, problems),
    blocks: readBlocks(data.blocks, problems),
  };

  const changed =
    !newer && JSON.stringify(sorted(data)) !== JSON.stringify(sorted(toJson(settings)));
  return { settings, changed, newer, problems };
}

function readLayouts(v: JsonValue | undefined, problems: string[]): Record<string, Layout> {
  if (v === undefined) return {};
  if (!isObject(v)) {
    problems.push('layouts: expected an object');
    return {};
  }
  const out: Record<string, Layout> = {};
  for (const [key, stored] of Object.entries(v)) {
    const grid = gridOf(key);
    if (!grid) {
      problems.push(`layouts.${key}: not a deck size`);
      continue;
    }
    const layout = readLayout(stored, grid.columns, grid.rows, problems, `layouts.${key}`);
    if (layout) out[key] = layout;
  }
  return out;
}

function readBlocks(v: JsonValue | undefined, problems: string[]): Record<string, BlockLook> {
  if (v === undefined) return {};
  if (!isObject(v)) {
    problems.push('blocks: expected an object');
    return {};
  }
  const out: Record<string, BlockLook> = {};
  for (const [key, stored] of Object.entries(v)) {
    const id = /^\d{1,3}$/.test(key) ? Number(key) : -1;
    if (id < 0 || id > 255 || !isObject(stored)) {
      problems.push(`blocks.${key}: not a block`);
      continue;
    }
    const label = cleanLabel(stored.label);
    const color = cleanColor(stored.color);
    if (label === undefined && color === undefined) continue;
    out[String(id)] = {
      ...(label === undefined ? {} : { label }),
      ...(color === undefined ? {} : { color }),
    };
  }
  return out;
}

/** The settings as a JSON object for the Stream Deck app. */
export function toJson(settings: GlobalSettings): JsonObject {
  return JSON.parse(JSON.stringify(settings)) as JsonObject;
}

/** Key order does not matter when deciding whether to write back. */
function sorted(v: JsonValue): JsonValue {
  if (Array.isArray(v)) return v.map(sorted);
  if (!isObject(v)) return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, sorted(v[k] ?? null)]),
  );
}

/** Longest port name kept. */
const PORT_NAME_MAX = 200;

class Reader {
  private readonly data: JsonObject;
  private readonly problems: string[];

  constructor(data: JsonObject, problems: string[]) {
    this.data = data;
    this.problems = problems;
  }

  private get(path: string): JsonValue | undefined {
    let v: JsonValue | undefined = this.data;
    for (const part of path.split('.')) {
      if (!isObject(v)) return undefined;
      v = v[part];
    }
    return v;
  }

  /** A port name, as `{name: value}` to spread; empty or missing: none (found by name). */
  port(path: string): Record<string, string> {
    const v = this.get(path);
    const name = path.slice(path.lastIndexOf('.') + 1);
    if (typeof v === 'string' && v.trim() !== '')
      return { [name]: v.trim().slice(0, PORT_NAME_MAX) };
    if (v !== undefined && v !== '' && v !== null) this.problems.push(`${path}: expected text`);
    return {};
  }

  int(path: string, fallback: number, min: number, max: number): number {
    const v = this.get(path);
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.problems.push(`${path}: expected a number`);
      return fallback;
    }
    const n = Math.round(v);
    if (n < min) {
      this.problems.push(`${path}: ${String(v)} is below ${String(min)}`);
      return min;
    }
    if (n > max) {
      this.problems.push(`${path}: ${String(v)} is above ${String(max)}`);
      return max;
    }
    return n;
  }

  choice<T extends string>(path: string, fallback: T, options: readonly T[]): T {
    const v = this.get(path);
    if (v === undefined) return fallback;
    if (typeof v === 'string' && (options as readonly string[]).includes(v)) return v as T;
    this.problems.push(`${path}: expected one of ${options.join(', ')}`);
    return fallback;
  }
}
