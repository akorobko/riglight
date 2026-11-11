// RigStore: the single source of truth for the unit's state, fed by the adaptor (packages/axefx).
//
// Every value is an entry with a state:
// - confirmed: the unit reported it.
// - pending: written by us and not confirmed yet. Whether the unit echoes set commands is an
//   open question (docs/protocol/axe-fx-sysex.md, section 3), so the adaptor asks for the value
//   again after every write and that reply settles the entry:
//     setPending(target, v)  -> pending; the write goes out
//     awaitReply(target)     -> the confirming request went out; from now on the unit's answer
//                               wins, even if it differs (that is a correction)
//     a unit value           -> equal to v, or after awaitReply: confirmed with that value;
//                               different before awaitReply: kept aside, still pending (a poll
//                               reply that crossed our write)
//     rollback(target)       -> no answer in time: back to the last unit value (or unknown)
//
// Change events are synchronous and batched: one event per applyDevice() call or batch().
// High-rate data (the tuner and the tempo beat, 5-pin only) lives in `live` and raises no
// events; renderers read it at frame time (docs/design/02-architecture.md, "Runtime decisions").

import { keyOf, type Key, type Target, type Value } from './targets.ts';

export type EntryState = 'confirmed' | 'pending';

export interface Entry {
  readonly target: Target;
  readonly value: Value;
  readonly state: EntryState;
}

export interface Update {
  readonly target: Target;
  readonly value: Value;
}

/**
 * idle: no port open, or waiting out the quiet start. probing: asking whether the unit answers.
 * syncing: reading the full state. live: in sync and answering polls. stale: was live, stopped
 * answering; values are the last known ones.
 */
export type ConnectionState = 'idle' | 'probing' | 'syncing' | 'live' | 'stale';

export interface StoreChange {
  /** Keys whose value or state changed (added, changed, removed). */
  readonly keys: ReadonlySet<Key>;
  /** The connection state changed. */
  readonly connection: boolean;
}

export type StoreListener = (change: StoreChange) => void;

/** The tuner's last reading (push data, 5-pin only). */
export interface TunerReading {
  /** 0 to 11, 0 = C. */
  readonly note: number;
  /** 0 to 5, 0 = low E. */
  readonly string: number;
  /** Offset from the note, 0 = in tune. */
  readonly cents: number;
  /** Clock time it arrived. */
  readonly at: number;
}

/** Push data beside the store: written at message rate, read at frame time, no events. */
export class LiveData {
  tuner: TunerReading | undefined;
  /** Clock time of the last tempo beat. */
  beatAt: number | undefined;

  reset(): void {
    this.tuner = undefined;
    this.beatAt = undefined;
  }
}

interface Slot {
  target: Target;
  value: Value;
  state: EntryState;
  /** Last value the unit reported; undefined if it never did. */
  device: Value | undefined;
  /** The confirming request has gone out (pending entries only). */
  awaitingReply: boolean;
}

export class RigStore {
  readonly live = new LiveData();
  readonly #slots = new Map<Key, Slot>();
  readonly #listeners = new Set<StoreListener>();
  #connection: ConnectionState = 'idle';
  #depth = 0;
  #changedKeys = new Set<Key>();
  #connectionChanged = false;

  // --- reading --------------------------------------------------------------------------

  get connection(): ConnectionState {
    return this.#connection;
  }

  get size(): number {
    return this.#slots.size;
  }

  get(target: Target): Entry | undefined {
    return this.getKey(keyOf(target));
  }

  getKey(key: Key): Entry | undefined {
    const s = this.#slots.get(key);
    return s && { target: s.target, value: s.value, state: s.state };
  }

  value(target: Target): Value | undefined {
    return this.#slots.get(keyOf(target))?.value;
  }

  /** The last value the unit reported, ignoring a pending write. */
  deviceValue(target: Target): Value | undefined {
    return this.#slots.get(keyOf(target))?.device;
  }

  isPending(target: Target): boolean {
    return this.#slots.get(keyOf(target))?.state === 'pending';
  }

  *entries(): IterableIterator<Entry> {
    for (const s of this.#slots.values()) {
      yield { target: s.target, value: s.value, state: s.state };
    }
  }

  // --- events ---------------------------------------------------------------------------

  subscribe(listener: StoreListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Runs `fn` and raises one change event for everything it changed. */
  batch<T>(fn: () => T): T {
    this.#depth++;
    try {
      return fn();
    } finally {
      this.#depth--;
      if (this.#depth === 0) this.#flush();
    }
  }

  #flush(): void {
    if (this.#changedKeys.size === 0 && !this.#connectionChanged) return;
    const change: StoreChange = { keys: this.#changedKeys, connection: this.#connectionChanged };
    this.#changedKeys = new Set();
    this.#connectionChanged = false;
    for (const listener of this.#listeners) listener(change);
  }

  // --- writing --------------------------------------------------------------------------

  setConnection(state: ConnectionState): void {
    if (state === this.#connection) return;
    this.batch(() => {
      this.#connection = state;
      this.#connectionChanged = true;
    });
  }

  /** Values reported by the unit. */
  applyDevice(updates: readonly Update[]): void {
    if (updates.length === 0) return;
    this.batch(() => {
      for (const u of updates) this.#applyOne(u);
    });
  }

  #applyOne({ target, value }: Update): void {
    const key = keyOf(target);
    const s = this.#slots.get(key);
    if (!s) {
      this.#slots.set(key, {
        target,
        value,
        state: 'confirmed',
        device: value,
        awaitingReply: false,
      });
      this.#changedKeys.add(key);
      return;
    }
    s.device = value;
    if (s.state === 'pending') {
      if (s.awaitingReply || s.value === value) {
        s.state = 'confirmed';
        s.value = value;
        s.awaitingReply = false;
        this.#changedKeys.add(key);
      }
      return;
    }
    if (s.value !== value) {
      s.value = value;
      this.#changedKeys.add(key);
    }
  }

  /** Shows a value we are writing, before the unit confirms it. */
  setPending(target: Target, value: Value): void {
    const key = keyOf(target);
    this.batch(() => {
      const s = this.#slots.get(key);
      if (s) {
        s.value = value;
        s.state = 'pending';
        s.awaitingReply = false;
      } else {
        this.#slots.set(key, {
          target,
          value,
          state: 'pending',
          device: undefined,
          awaitingReply: false,
        });
      }
      this.#changedKeys.add(key);
    });
  }

  /** The request that reports this target's value has been sent: its answer settles it. */
  awaitReply(target: Target): void {
    const s = this.#slots.get(keyOf(target));
    if (s?.state === 'pending') s.awaitingReply = true;
  }

  /** Abandons a pending value: back to the last unit value, or unknown. True if it was pending. */
  rollback(target: Target): boolean {
    const key = keyOf(target);
    const s = this.#slots.get(key);
    if (s?.state !== 'pending') return false;
    this.batch(() => {
      if (s.device === undefined) {
        this.#slots.delete(key);
      } else {
        s.value = s.device;
        s.state = 'confirmed';
        s.awaitingReply = false;
      }
      this.#changedKeys.add(key);
    });
    return true;
  }

  /**
   * Removes every entry `remove` returns true for, pending ones included: the blocks of the previous
   * preset, or blocks a new status dump no longer lists.
   */
  removeWhere(remove: (target: Target) => boolean): void {
    this.batch(() => {
      for (const [key, s] of this.#slots) {
        if (remove(s.target)) {
          this.#slots.delete(key);
          this.#changedKeys.add(key);
        }
      }
    });
  }

  /** Forgets every value and the live data (another unit, or a reset). */
  clear(): void {
    this.batch(() => {
      for (const key of this.#slots.keys()) this.#changedKeys.add(key);
      this.#slots.clear();
    });
    this.live.reset();
  }
}
