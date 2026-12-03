// Key controllers: one per spec type. A controller turns the unit's state into what the key
// shows (a view model for packages/render) and the key's gestures into commands. Pure apart
// from the commands: everything comes in through the KeyContext.

import type { UpdatesMode } from '@riglight/axefx';
import {
  controlChange,
  programChange,
  type LooperButton as MidiLooperButton,
} from '@riglight/midi';
import { T, type RigStore } from '@riglight/model';
import type {
  BankKey,
  BlockChannelKey,
  BlockKey,
  KeyView,
  LooperButton,
  LooperState,
  MidiKey,
  PageKey,
  PresetKey,
  PresetStepKey,
  SceneKey,
  StatusKey,
  TempoKey,
  TunerKey,
} from '@riglight/render';
import { blockLabel, hasBlock, presetChain } from './chain.ts';
import type { Gesture, GestureOptions } from './gestures.ts';
import type { RigControl } from './rig.ts';
import { blockLook, UPDATES_SETTINGS, type GlobalSettings } from './settings.ts';
import type { BankRow, BlockRef, Direction, KeySpec, MidiSend } from './specs.ts';

/** Where a bank of the page shown is, and how far it can go. */
export interface BankState {
  readonly row: BankRow;
  /** Item number (from 0) of its first key. */
  readonly offset: number;
  /** Keys in the bank. */
  readonly size: number;
  /** Items the row has now: presets, the loaded preset's blocks, scenes. */
  readonly total: number;
}

/** Navigation on the key's device that the controllers can ask for. */
export interface Navigator {
  /** The page shown, from 0, and the names of the layout's pages. */
  readonly page: number;
  /** The device shows a Riglight layout: a block's long press opens the detail overlay. */
  readonly layout: boolean;
  readonly pages: readonly string[];
  /** The layout's Home page, from 0. */
  readonly home: number;
  goToPage(index: number): void;
  /** Leaves the Riglight profile for the profile the device showed before it. */
  leave(): void;
  /** Opens the Riglight profile on this device; false when its model has none. */
  openRiglight(): boolean;
  /** The page's bank of a row; undefined when the page has none. */
  bank(row: BankRow): BankState | undefined;
  moveBank(row: BankRow, direction: Direction): void;
  /** Opens the block detail overlay; false when the device shows no Riglight layout. */
  openDetail(block: number): boolean;
  /** The block the overlay shows; undefined while it is closed. */
  detail(): number | undefined;
  closeDetail(): void;
}

export interface KeyContext {
  readonly rig: RigControl;
  /** Now, on the clock the live data is stamped with. */
  readonly now: number;
  readonly settings: GlobalSettings;
  /** The key is held down. */
  readonly held: boolean;
  /** State kept for this key across gestures (the preset a held step key went to). */
  readonly memo: Record<string, unknown>;
  /** What MIDI message toggles last sent, by `toggleId`: on or off. */
  readonly toggles: Map<string, boolean>;
  readonly nav: Navigator;
  /** Shows the app's "did not work" mark on the key. */
  alert(): void;
  /** Shows the app's "done" mark on the key. */
  ok(): void;
  /** Uses and stores new global settings (the Status key's Updates switch). */
  saveSettings(settings: GlobalSettings): void;
  /** Opens the Control Center; false when there is none (tests without one). */
  openControlCenter(): boolean;
}

export interface Controller<S extends KeySpec> {
  /** What the key listens for. */
  options(spec: S, ctx: KeyContext): GestureOptions;
  /** What the key shows; undefined: nothing (a blank key). */
  view(spec: S, ctx: KeyContext): KeyView | undefined;
  gesture(spec: S, gesture: Gesture, ctx: KeyContext): void;
  /** The key follows live data (tuner, beat) and is drawn at the live rate. */
  animated?(spec: S, ctx: KeyContext): boolean;
}

type ControllerMap = { [K in KeySpec['type']]: Controller<Extract<KeySpec, { type: K }>> };

// --- reading the unit ---------------------------------------------------------------------

/** The unit is answering (or reading its state): values are current. */
export const isOnline = (store: RigStore): boolean =>
  store.connection === 'live' || store.connection === 'syncing';

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The loaded preset (pending while a select waits for the unit). */
const currentPreset = (store: RigStore): number | undefined => num(store.value(T.presetNumber));

/** A stored preset's name, asked for when not known yet. */
function presetName(ctx: KeyContext, preset: number): string | undefined {
  const store = ctx.rig.store;
  if (preset === num(store.deviceValue(T.presetNumber))) {
    const name = str(store.deviceValue(T.presetName));
    if (name !== undefined) return name;
  }
  const name = str(store.value(T.storedPresetName(preset)));
  if (name === undefined && store.connection === 'live') ctx.rig.readPresetName(preset);
  return name;
}

/**
 * A held Preset Up/Down key stops scrolling after this long and loads the preset it reached, as
 * if it were let go: the app sometimes loses a key up, which left the key scrolling (issue #18).
 * 30 s is about 300 presets at the default pace.
 */
export const PRESET_SCROLL_MAX_MS = 30_000;

/** The page (from 0) a page key goes to. */
function pageTarget(spec: Extract<KeySpec, { type: 'page' }>, nav: Navigator): number {
  const count = Math.max(1, nav.pages.length);
  if (spec.to === 'home') return nav.home;
  if (spec.to === 'previous') return (nav.page - 1 + count) % count;
  return spec.to ?? (nav.page + 1) % count;
}

function stepPreset(ctx: KeyContext, from: number | undefined, direction: 'up' | 'down') {
  if (from === undefined) return undefined;
  const count = ctx.rig.profile.presetCount;
  return (from + (direction === 'up' ? 1 : -1) + count) % count;
}

/** A block reference as a block ID: the chain place resolved against the loaded preset. */
export function blockId(ctx: KeyContext, ref: BlockRef): number | undefined {
  if ('id' in ref) return ref.id;
  return presetChain(ctx.rig.store, ctx.rig.profile)[ref.chain]?.id;
}

interface BlockFacts {
  readonly type: string;
  /** What the key calls the block: the name given to it, else its own ("Amp 1"). */
  readonly label: string;
  /** The colour given to the block, if any. */
  readonly tint: string | undefined;
  readonly bypassed: boolean | undefined;
  readonly channel: number | undefined;
  readonly channels: number | undefined;
  readonly missing: boolean;
  readonly offline: boolean;
}

function blockFacts(ctx: KeyContext, ref: BlockRef): BlockFacts {
  const store = ctx.rig.store;
  const offline = !isOnline(store);
  const id = blockId(ctx, ref);
  if (id === undefined) {
    // A chain place the loaded preset has no block for.
    return {
      type: 'unknown',
      label: 'chain' in ref ? `Block ${String(ref.chain + 1)}` : 'Block',
      tint: undefined,
      bypassed: undefined,
      channel: undefined,
      channels: undefined,
      missing: !offline,
      offline,
    };
  }
  const info = ctx.rig.profile.block(id);
  const bypassed = store.value(T.bypassed(id));
  const look = blockLook(ctx.settings, id);
  return {
    type: info.type,
    label: look.label ?? blockLabel(info),
    tint: look.color,
    bypassed: typeof bypassed === 'boolean' ? bypassed : undefined,
    channel: num(store.value(T.channel(id))),
    channels: num(store.value(T.channels(id))),
    missing: !offline && store.connection === 'live' && !hasBlock(store, id),
    offline,
  };
}

function nextChannel(ctx: KeyContext, id: number): boolean {
  const store = ctx.rig.store;
  const channels = num(store.value(T.channels(id))) ?? 0;
  const channel = num(store.value(T.channel(id)));
  if (channels < 2 || channel === undefined) return false;
  return ctx.rig.setChannel(id, (channel + 1) % channels);
}

/** The looper state from the bits of function 0F. */
export function looperState(bits: number | undefined): LooperState | undefined {
  if (bits === undefined) return undefined;
  return {
    record: (bits & 0x01) !== 0,
    play: (bits & 0x02) !== 0,
    overdub: (bits & 0x04) !== 0,
    once: (bits & 0x08) !== 0,
    reverse: (bits & 0x10) !== 0,
    half: (bits & 0x20) !== 0,
  };
}

const LOOPER_COMMAND: Readonly<Record<LooperButton, MidiLooperButton>> = {
  record: 'record',
  play: 'play',
  undo: 'undo',
  once: 'once',
  reverse: 'reverse',
  half: 'halfSpeed',
};

/** A tuner reading this old is no longer shown (the tuner sends one every 50 ms or so). */
export const TUNER_HOLD_MS = 500;
/** The tempo key flashes this long on each beat. */
export const BEAT_FLASH_MS = 150;

const ROW_NAMES: Readonly<Record<BankRow, string>> = {
  presets: 'Presets',
  blocks: 'Blocks',
  scenes: 'Scenes',
};

/** First and last item a bank shows, as its keys number them (presets from 0, others from 1). */
export function bankRange(b: BankState): { first: number; last: number; total: number } {
  const base = b.row === 'presets' ? 0 : 1;
  const last = Math.min(b.offset + b.size, b.total) - 1;
  return { first: b.offset + base, last: Math.max(b.offset, last) + base, total: b.total };
}

const updatesMode = (mode: UpdatesMode | undefined): StatusKey['updates'] => mode;

/** How long a MIDI message key stays lit after it sent. */
export const MIDI_FLASH_MS = 250;

/** What a MIDI message key shows as its message: "PC 5", "CC 64". */
export function midiMessageText(m: MidiSend): string {
  return `${m.message === 'pc' ? 'PC' : 'CC'} ${String(m.number)}`;
}

/**
 * A port name short enough for the top line of a key: the words that tell ports apart, in
 * capitals, without the driver's port numbers ("MIDISPORT 2x2 Anniversary Port 1" ->
 * "MIDISPORT 2X2 ANNIVERSARY 1").
 */
export function shortPort(port: string): string {
  return port
    .replace(/\s*\[.*?\]|\s*\(.*?\)/g, '')
    .replace(/\bport\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Toggles that send the same control change to the same port share their state. */
export const toggleId = (m: MidiSend): string =>
  `${m.port ?? ''}|${String(m.channel)}|${String(m.number)}`;

/** The bytes a MIDI message key sends; `on` picks the value of a toggle. */
export function midiBytes(m: MidiSend, on: boolean): Uint8Array {
  const channel = m.channel - 1;
  if (m.message === 'pc') return programChange(m.number, channel);
  if (m.message === 'cc') return controlChange(m.number, m.value, channel);
  return controlChange(m.number, on ? m.value : m.off, channel);
}

/** Fires on key down: the key has no other gesture. */
const TAP: GestureOptions = {};

const ignore = (): void => undefined;

// --- the controllers ----------------------------------------------------------------------

export const CONTROLLERS: ControllerMap = {
  empty: {
    options: () => TAP,
    view: () => undefined,
    gesture: ignore,
  },

  preset: {
    options: () => TAP,
    view(spec, ctx): PresetKey {
      const store = ctx.rig.store;
      const offline = !isOnline(store);
      const loaded = currentPreset(store);
      const loading = store.isPending(T.presetNumber);
      if (spec.preset === undefined) {
        return {
          kind: 'preset',
          number: loaded,
          name: loading || loaded === undefined ? undefined : str(store.value(T.presetName)),
          current: true,
          pending: loading,
          offline,
          tint: spec.color,
        };
      }
      return {
        kind: 'preset',
        number: spec.preset,
        name: spec.label ?? presetName(ctx, spec.preset),
        tint: spec.color,
        active: !offline && loaded === spec.preset && !loading,
        pending: loading && loaded === spec.preset,
        offline,
      };
    },
    gesture(spec, g, ctx) {
      if (spec.preset === undefined) {
        // The loaded preset's key: a tap goes to the presets page, if there is one.
        if (g.type === 'tap') {
          const presets = ctx.nav.pages.indexOf('Presets');
          if (presets >= 0) ctx.nav.goToPage(presets);
          else ctx.alert();
        }
        return;
      }
      if (g.type === 'tap' && !ctx.rig.selectPreset(spec.preset)) ctx.alert();
    },
  },

  presetStep: {
    options: (_spec, ctx) => ({
      repeat: {
        delayMs: ctx.settings.gestures.repeatDelayMs,
        intervalMs: ctx.settings.gestures.repeatIntervalMs,
        maxMs: PRESET_SCROLL_MAX_MS,
      },
    }),
    view(spec, ctx): PresetStepKey {
      const target = num(ctx.memo.target);
      const next = target ?? stepPreset(ctx, currentPreset(ctx.rig.store), spec.direction);
      return {
        kind: 'presetStep',
        direction: spec.direction,
        next,
        nextName: next === undefined ? undefined : presetName(ctx, next),
        held: ctx.held,
        hold: 'SCROLL',
        offline: !isOnline(ctx.rig.store),
      };
    },
    gesture(spec, g, ctx) {
      // Holding the key moves the preset it goes to; the preset loads once, on release, so a
      // long scroll does not load every preset on the way (stale-reply quirk).
      if (g.type === 'repeat') {
        const from = g.count === 0 ? currentPreset(ctx.rig.store) : num(ctx.memo.target);
        ctx.memo.target = stepPreset(ctx, from, spec.direction);
      } else if (g.type === 'release') {
        const target = num(ctx.memo.target);
        delete ctx.memo.target;
        if (target === undefined || !ctx.rig.selectPreset(target)) ctx.alert();
      }
    },
  },

  scene: {
    options: () => TAP,
    view(spec, ctx): SceneKey {
      const store = ctx.rig.store;
      const offline = !isOnline(store);
      const scene = num(store.value(T.scene));
      const isThis = scene === spec.n - 1;
      return {
        kind: 'scene',
        n: spec.n,
        name: spec.label ?? str(store.value(T.sceneName(spec.n - 1))),
        tint: spec.color,
        active: !offline && isThis && !store.isPending(T.scene),
        pending: isThis && store.isPending(T.scene),
        offline,
      };
    },
    gesture(spec, g, ctx) {
      if (g.type === 'tap' && !ctx.rig.setScene(spec.n - 1)) ctx.alert();
    },
  },

  block: {
    options: (_spec, ctx) => ({ longPressMs: ctx.settings.gestures.longPressMs }),
    view(spec, ctx): BlockKey {
      const b = blockFacts(ctx, spec.block);
      const id = blockId(ctx, spec.block);
      const store = ctx.rig.store;
      const pending =
        id !== undefined && (store.isPending(T.bypassed(id)) || store.isPending(T.channel(id)));
      return {
        kind: 'block',
        type: b.type,
        label: b.label,
        tint: b.tint,
        bypassed: b.bypassed,
        channel: b.channel,
        channels: b.channels,
        missing: b.missing,
        pending,
        offline: b.offline,
        // A long press opens the channels on a Riglight layout, else steps to the next one.
        hold:
          !b.offline && !b.missing && (b.channels ?? 0) > 1
            ? ctx.nav.layout
              ? 'CHANNELS'
              : 'NEXT CH'
            : undefined,
      };
    },
    gesture(spec, g, ctx) {
      const id = blockId(ctx, spec.block);
      if (g.type === 'tap') {
        if (id === undefined || !ctx.rig.toggleBypass(id)) ctx.alert();
      } else if (g.type === 'longPress') {
        // On a Riglight layout: the block detail overlay; elsewhere the next channel.
        if (id === undefined) ctx.alert();
        else if (!ctx.nav.openDetail(id) && !nextChannel(ctx, id)) ctx.alert();
      }
    },
  },

  blockChannel: {
    options: () => TAP,
    view(spec, ctx): BlockChannelKey | undefined {
      const b = blockFacts(ctx, spec.block);
      const id = blockId(ctx, spec.block);
      return {
        kind: 'blockChannel',
        type: b.type,
        label: b.label,
        tint: b.tint,
        channel: b.channel,
        channels: b.channels,
        missing: b.missing,
        select: spec.channel,
        pending: id !== undefined && ctx.rig.store.isPending(T.channel(id)),
        offline: b.offline,
      };
    },
    gesture(spec, g, ctx) {
      if (g.type !== 'tap') return;
      const id = blockId(ctx, spec.block);
      const sent =
        id !== undefined &&
        (spec.channel === undefined ? nextChannel(ctx, id) : ctx.rig.setChannel(id, spec.channel));
      if (!sent) ctx.alert();
    },
  },

  tuner: {
    options: () => TAP,
    view(_spec, ctx): TunerKey {
      const { rig, now } = ctx;
      const on = rig.tunerOn;
      const r = rig.store.live.tuner;
      const fresh = r !== undefined && now - r.at <= TUNER_HOLD_MS;
      return {
        kind: 'tuner',
        on,
        push: rig.push,
        reading:
          on !== false && fresh ? { note: r.note, string: r.string, cents: r.cents } : undefined,
        offline: !isOnline(rig.store),
      };
    },
    gesture(_spec, g, ctx) {
      if (g.type === 'tap' && !ctx.rig.setTuner(ctx.rig.tunerOn !== true)) ctx.alert();
    },
    animated: (_spec, ctx) => ctx.rig.push && ctx.rig.tunerOn !== false,
  },

  tempo: {
    options: () => TAP,
    view(_spec, ctx): TempoKey {
      const { rig, now } = ctx;
      const beatAt = rig.store.live.beatAt;
      return {
        kind: 'tempo',
        bpm: num(rig.store.value(T.tempo)),
        push: rig.push,
        beat: rig.push && beatAt !== undefined && now - beatAt < BEAT_FLASH_MS,
        pending: rig.store.isPending(T.tempo),
        offline: !isOnline(rig.store),
      };
    },
    gesture(_spec, g, ctx) {
      if (g.type === 'tap' && !ctx.rig.tapTempo()) ctx.alert();
    },
    animated: (_spec, ctx) => ctx.rig.push,
  },

  looper: {
    options: () => TAP,
    view: (spec, ctx) => ({
      kind: 'looper',
      button: spec.button,
      state: looperState(num(ctx.rig.store.value(T.looper))),
      offline: !isOnline(ctx.rig.store),
    }),
    gesture(spec, g, ctx) {
      if (g.type === 'tap' && !ctx.rig.looperPress(LOOPER_COMMAND[spec.button])) ctx.alert();
    },
  },

  status: {
    options: (_spec, ctx) => ({ longPressMs: ctx.settings.gestures.longPressMs }),
    view(_spec, ctx): StatusKey {
      const { rig } = ctx;
      const link = rig.store.connection;
      const firmware = str(rig.store.value(T.firmware));
      return {
        kind: 'status',
        link,
        device: link === 'idle' && rig.problem !== undefined ? undefined : rig.profile.model,
        firmware,
        updates: updatesMode(rig.mode),
        message: link === 'idle' ? rig.problem : undefined,
        hold: 'UPDATES',
      };
    },
    gesture(_spec, g, ctx) {
      if (g.type === 'tap') {
        // The Control Center has the connection's details; without one, read everything again.
        if (!ctx.openControlCenter()) {
          ctx.rig.resync();
          ctx.ok();
        }
      } else if (g.type === 'longPress') {
        // Auto -> Polling -> Real time -> Auto.
        const s = ctx.settings;
        const i = UPDATES_SETTINGS.indexOf(s.connection.updates);
        const updates = UPDATES_SETTINGS[(i + 1) % UPDATES_SETTINGS.length] ?? 'auto';
        ctx.saveSettings({ ...s, connection: { ...s.connection, updates } });
        ctx.ok();
      }
    },
  },

  open: {
    options: () => TAP,
    view: (_spec, ctx) => ({
      kind: 'launcher',
      device: ctx.rig.store.connection === 'live' ? ctx.rig.profile.model : undefined,
    }),
    gesture(_spec, g, ctx) {
      if (g.type === 'tap' && !ctx.nav.openRiglight()) ctx.alert();
    },
  },

  midi: {
    options: () => TAP,
    view(spec, ctx): MidiKey {
      const unit = spec.port === undefined;
      const offline = unit && !isOnline(ctx.rig.store);
      const noPort = !unit && !ctx.rig.outputPorts().includes(spec.port);
      const sentAt = ctx.memo.sentAt;
      return {
        kind: 'midi',
        name: spec.label,
        message: midiMessageText(spec),
        target: `${unit ? ctx.rig.profile.model.toUpperCase() : shortPort(spec.port)} · CH ${String(spec.channel)}`,
        on: spec.message === 'toggle' ? ctx.toggles.get(toggleId(spec)) === true : undefined,
        sent:
          spec.message !== 'toggle' &&
          typeof sentAt === 'number' &&
          ctx.now - sentAt < MIDI_FLASH_MS,
        noPort,
        offline,
        tint: spec.color,
      };
    },
    gesture(spec, g, ctx) {
      if (g.type !== 'tap') return;
      // A toggle goes on from off; Riglight cannot read the other gear, so it keeps what it sent.
      const on = spec.message === 'toggle' ? ctx.toggles.get(toggleId(spec)) !== true : true;
      if (!ctx.rig.sendMidi(spec.port, midiBytes(spec, on))) {
        ctx.alert();
        return;
      }
      if (spec.message === 'toggle') ctx.toggles.set(toggleId(spec), on);
      else ctx.memo.sentAt = ctx.now;
    },
    animated: (spec, ctx) =>
      spec.message !== 'toggle' &&
      typeof ctx.memo.sentAt === 'number' &&
      ctx.now - ctx.memo.sentAt < MIDI_FLASH_MS * 2,
  },

  slot: {
    // Resolved by the runtime into the key the bank shows; never drawn as such.
    options: () => TAP,
    view: () => undefined,
    gesture: ignore,
  },

  bank: {
    options: (_spec, ctx) => ({ longPressMs: ctx.settings.gestures.longPressMs }),
    view(spec, ctx): BankKey | undefined {
      const b = ctx.nav.bank(spec.row);
      if (!b) return undefined;
      return {
        kind: 'bank',
        direction: 'next',
        row: ROW_NAMES[spec.row],
        ...bankRange(b),
        hold: 'PREVIOUS',
      };
    },
    gesture(spec, g, ctx) {
      if (g.type === 'tap') ctx.nav.moveBank(spec.row, 'next');
      else if (g.type === 'longPress') ctx.nav.moveBank(spec.row, 'prev');
    },
  },

  page: {
    options: (spec, ctx) =>
      // A standalone Page key (or one that goes somewhere fixed) has no hold.
      spec.to === undefined && ctx.nav.layout
        ? { longPressMs: ctx.settings.gestures.longPressMs }
        : TAP,
    view(spec, ctx): PageKey {
      const { page, pages, home } = ctx.nav;
      const count = Math.max(1, pages.length);
      const to = pageTarget(spec, ctx.nav);
      const view = {
        kind: 'page' as const,
        direction: spec.to === 'previous' ? ('prev' as const) : ('next' as const),
        name: pages[to] ?? '',
        index: page + 1,
        count: pages.length,
      };
      if (spec.to === 'home') return { ...view, title: page === home ? 'HOME' : 'TO HOME' };
      if (spec.to !== undefined) return view;
      return {
        ...view,
        name: pages[(page + 1) % count] ?? '',
        hold: page > 0 ? 'PREVIOUS' : 'EXIT',
      };
    },
    gesture(spec, g, ctx) {
      const { page } = ctx.nav;
      if (g.type === 'tap') {
        // Pages exist only where the deck shows the Riglight layout.
        if (!ctx.nav.layout) ctx.alert();
        else ctx.nav.goToPage(pageTarget(spec, ctx.nav));
      } else if (g.type === 'longPress') {
        // A hold goes back a page; on the first page it leaves the Riglight profile (issue #21).
        if (page > 0) ctx.nav.goToPage(page - 1);
        else ctx.nav.leave();
      }
    },
  },

  detail: {
    // Only the Back key gets here: the runtime turns the overlay's block and channel keys into
    // Block and Block Channel keys for the block it shows.
    options: () => TAP,
    view(spec, ctx): PageKey | undefined {
      if (spec.control !== 'back') return undefined;
      const id = ctx.nav.detail();
      return {
        kind: 'page',
        direction: 'prev',
        name: 'Back',
        title:
          id === undefined
            ? undefined
            : (blockLook(ctx.settings, id).label ?? blockLabel(ctx.rig.profile.block(id))),
        index: 1,
        count: 1,
      };
    },
    gesture(spec, g, ctx) {
      if (spec.control === 'back' && g.type === 'tap') ctx.nav.closeDetail();
    },
  },
};

/** The controller for a spec, typed for that spec. */
export function controllerFor<S extends KeySpec>(spec: S): Controller<S> {
  return CONTROLLERS[spec.type] as unknown as Controller<S>;
}
