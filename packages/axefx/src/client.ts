// AxeFxClient: connection state machine, polling, preset-change resync and optimistic writes on
// top of the function table. Transport-agnostic: it sends through a link and is fed with what
// the inputs receive; connectAxeFx() (connect.ts) wires it to a MidiTransport.
//
// What the captures taught (docs/protocol/axe-fx-sysex.md, section 6) and how it is handled:
// - Nothing is pushed over USB and there is no heartbeat: poll `0D 7F 7F`, `0C 7F` and `13`
//   every 250 ms while live, `14` and `0F` every second; stale after 3 unanswered preset polls.
// - Axe-Edit shares the port and our input sees its replies: only a reply that answers the
//   request in flight is used (the queue); everything else is dropped.
// - Whether writes echo is open: show the value as pending, ask for it again shortly after the
//   write and let that reply settle it.
// - A reported boot-time flood resets the unit: nothing is sent for 3 s after start().
// - Tuner and tempo beat come only on the 5-pin MIDI Out. With a 5-pin input the Updates
//   setting can switch to Real time (docs/design/02-architecture.md).
//
//   idle --start, 3 s quiet--> probing --preset reply--> syncing --batch answered--> live
//                                 ^                         | preset unanswered       | 3 polls missed
//                                 +-------------------------+                         v
//                                                syncing <--preset reply-- stale <----+

import { EventEmitter } from 'node:events';
import {
  decodeFrame,
  decodeFrameMessage,
  MODEL,
  systemClock,
  type Clock,
  type LooperButton,
  type Message,
} from '@riglight/midi';
import {
  keyOf,
  profileForModel,
  T,
  type ConnectionState,
  type DeviceProfile,
  type Key,
  type RigStore,
  type Target,
  type Value,
} from '@riglight/model';
import {
  confirmRequestFor,
  encodeCommand,
  encodeRequest,
  updatesFor,
  type Command,
  type Request,
} from './functions.ts';
import { PRIORITY, RequestQueue, type Priority, type QueuePacing } from './queue.ts';

/** How the client learns about changes made on the unit (docs/design/02-architecture.md). */
export type UpdatesSetting = 'auto' | 'polling' | 'realtime';
/** What the client is doing now: Auto resolves to one of these. */
export type UpdatesMode = 'polling' | 'realtime';

export interface MidiLink {
  /** Sends one message; false when it could not be sent (port closed). */
  send(bytes: Uint8Array): boolean;
}

export interface ClientOptions extends QueuePacing {
  /** The model byte to address (default `10`, Axe-Fx III). */
  readonly model: number;
  /** The unit's MIDI channel for preset select, 0 to 15 (default 0, channel 1). */
  readonly midiChannel: number;
  /** Silence after start() before the first request (default 3000 ms). */
  readonly quietStartMs: number;
  /** Preset query interval while probing or stale (default 1000 ms). */
  readonly probeIntervalMs: number;
  /** Poll interval for preset, scene and blocks in Polling mode (default 250 ms). */
  readonly pollMs: number;
  /** The same in Real time mode, where a program change on the 5-pin input triggers a read (default 1000 ms). */
  readonly realtimePollMs: number;
  /** Poll interval for tempo and looper (default 1000 ms). */
  readonly slowPollMs: number;
  /** Unanswered preset polls before live turns stale (default 3). */
  readonly staleAfterMisses: number;
  /** Delay between a write and the request that confirms it (default 50 ms). */
  readonly confirmDelayMs: number;
  /** The same for a preset select (default 250 ms; inferred, the unit loads the preset first). */
  readonly presetConfirmDelayMs: number;
  /** Roll a write back when no reply settled it this long after the confirming request (default 1000 ms). */
  readonly confirmTimeoutMs: number;
  readonly updates: UpdatesSetting;
  /** The 5-pin input's port name, when there is one. Push data and program changes come from it. */
  readonly pushInput: string | undefined;
  /** Auto drops back to Polling after this long without a tempo beat (default 3000 ms). */
  readonly beatTimeoutMs: number;
}

export const DEFAULT_CLIENT_OPTIONS: ClientOptions = {
  model: MODEL.axeFx3,
  midiChannel: 0,
  quietStartMs: 3000,
  probeIntervalMs: 1000,
  pollMs: 250,
  realtimePollMs: 1000,
  slowPollMs: 1000,
  staleAfterMisses: 3,
  confirmDelayMs: 50,
  presetConfirmDelayMs: 250,
  confirmTimeoutMs: 1000,
  updates: 'auto',
  pushInput: undefined,
  beatTimeoutMs: 3000,
  spacingMs: 10,
  replyTimeoutMs: 250,
  presetSelectRestMs: 50,
};

/** One MIDI message in or out, for the packet log. */
export interface Traffic {
  readonly dir: 'in' | 'out';
  readonly bytes: Uint8Array;
  /** Input port name for incoming messages. */
  readonly port?: string;
  /** For incoming: used (answered a request or push data), or ignored. */
  readonly used?: boolean;
}

export interface ClientEvents {
  state: [state: ConnectionState, previous: ConnectionState];
  /** Polling or Real time; changes under Auto when the beat starts or stops. */
  mode: [mode: UpdatesMode];
  /** The unit loaded another preset (or the current one was renamed); a preset sync is under way. */
  presetChanged: [preset: number];
  /** A write was rolled back: no confirming reply, it could not be sent, or the connection was lost. */
  commandFailed: [target: Target, value: Value, reason: string];
  traffic: [traffic: Traffic];
}

interface PendingWrite {
  readonly target: Target;
  readonly value: Value;
  readonly seq: number;
  timers: unknown[];
}

const isBlockState = (t: Target) => t.scope === 'block';

export class AxeFxClient extends EventEmitter<ClientEvents> {
  readonly store: RigStore;
  readonly options: ClientOptions;
  readonly profile: DeviceProfile;
  readonly #link: MidiLink;
  readonly #clock: Clock;
  readonly #queue: RequestQueue;
  #state: ConnectionState = 'idle';
  #mode: UpdatesMode = 'polling';
  /** Bumped on every state change, so callbacks from an earlier state can tell they are stale. */
  #token = 0;
  #timers: unknown[] = [];
  #misses = 0;
  /** The preset number and name the unit last reported, to spot preset changes. */
  #preset: { number: number; name: string } | undefined;
  #firmwareRead = false;
  readonly #pending = new Map<Key, PendingWrite>();
  #seq = 0;

  constructor(
    link: MidiLink,
    store: RigStore,
    options: Partial<ClientOptions> & { readonly clock?: Clock } = {},
  ) {
    super();
    this.#link = link;
    this.store = store;
    this.#clock = options.clock ?? systemClock;
    this.options = { ...DEFAULT_CLIENT_OPTIONS, ...options };
    this.profile = profileForModel(this.options.model);
    const model = this.options.model;
    this.#queue = new RequestQueue(
      {
        sendRequest: (r) => this.#send(encodeRequest(r, model)),
        sendCommand: (c) => this.#send(encodeCommand(c, model)),
      },
      this.#clock,
      this.options,
    );
    this.#mode =
      this.options.updates === 'realtime' && this.options.pushInput ? 'realtime' : 'polling';
  }

  get state(): ConnectionState {
    return this.#state;
  }

  get mode(): UpdatesMode {
    return this.#mode;
  }

  // --- lifecycle --------------------------------------------------------------------------

  /** The ports are open: wait out the quiet start, then probe. Does nothing unless idle. */
  start(): void {
    if (this.#state !== 'idle') return;
    this.#leave();
    const token = this.#token;
    this.#after(this.options.quietStartMs, () => {
      if (token === this.#token) this.#enterProbing('probing');
    });
  }

  /** The ports are closed or the client is shut: idle, writes in flight rolled back. */
  stop(): void {
    this.#leave();
    this.#failAll('stopped');
    this.#queue.clear();
    this.#preset = undefined;
    this.#firmwareRead = false;
    this.store.live.reset();
    this.#setState('idle');
  }

  /** Reads everything again (no-op unless live or stale). */
  resync(): void {
    if (this.#state === 'live' || this.#state === 'stale') this.#enterSyncing();
  }

  /** Reads a stored preset's name for the preset browser, behind everything else. */
  readPresetName(preset: number): void {
    if (this.#state === 'live') {
      this.#query({ type: 'storedPresetName', preset }, PRIORITY.background);
    }
  }

  // --- receiving --------------------------------------------------------------------------

  /** Feeds one message from an input port. */
  receive(bytes: Uint8Array, port: string): void {
    const used = this.#state !== 'idle' && this.#handle(bytes, port);
    this.emit('traffic', { dir: 'in', bytes, port, used });
  }

  #handle(bytes: Uint8Array, port: string): boolean {
    const status = bytes[0] ?? 0;
    if ((status & 0xf0) === 0xc0) {
      // A program change on the 5-pin input (Send MIDI PC): the unit loaded a preset.
      if (this.#state === 'live' && port === this.options.pushInput) {
        this.#query({ type: 'preset' }, PRIORITY.confirm);
        return true;
      }
      return false;
    }
    const frame = decodeFrame(bytes);
    if (frame?.model !== this.options.model) return false;
    const message = decodeFrameMessage(frame);
    if (message.kind === 'tuner') {
      const { note, string, cents } = message;
      this.store.live.tuner = { note, string, cents, at: this.#clock.now() };
      return true;
    }
    if (message.kind === 'tempoBeat') {
      this.store.live.beatAt = this.#clock.now();
      this.#updateMode();
      return true;
    }
    return this.#queue.receive(message);
  }

  /** Applies a reply to one of our requests. */
  #apply(request: Request, reply: Message): void {
    const updates = updatesFor(request, reply);
    this.store.batch(() => {
      if (reply.kind === 'status') {
        // The dump lists every block of the current preset: the others are gone, and writes to
        // them can't succeed.
        const listed = new Set(reply.blocks.map((b) => b.block));
        const gone = (t: Target) => t.scope === 'block' && !listed.has(t.block);
        for (const [key, write] of [...this.#pending]) {
          if (gone(write.target)) this.#fail(key, 'no such block');
        }
        this.store.removeWhere(gone);
      }
      this.store.applyDevice(updates);
    });
    this.#settle();
  }

  // --- states -----------------------------------------------------------------------------

  #setState(state: ConnectionState): void {
    const previous = this.#state;
    if (state === previous) return;
    this.#state = state;
    this.store.setConnection(state);
    this.emit('state', state, previous);
  }

  #leave(): void {
    for (const t of this.#timers) this.#clock.clearTimeout(t);
    this.#timers = [];
    this.#token++;
  }

  #after(ms: number, fn: () => void): void {
    const handle = this.#clock.setTimeout(() => {
      this.#timers = this.#timers.filter((t) => t !== handle);
      fn();
    }, ms);
    this.#timers.push(handle);
  }

  /** Repeats `fn` every `ms` (read anew each time) while the state lasts. */
  #every(ms: () => number, fn: () => void): void {
    const token = this.#token;
    const tick = () => {
      if (token !== this.#token) return;
      fn();
      if (token === this.#token) this.#after(ms(), tick);
    };
    this.#after(ms(), tick);
  }

  /** probing and stale: ask for the preset until the unit answers, then sync. */
  #enterProbing(state: 'probing' | 'stale'): void {
    this.#leave();
    this.#setState(state);
    const probe = () => {
      const token = this.#token;
      this.#queue.query({ type: 'preset' }, PRIORITY.sync, {
        onReply: (reply) => {
          if (reply && token === this.#token) this.#enterSyncing();
        },
      });
    };
    probe();
    this.#every(() => this.options.probeIntervalMs, probe);
  }

  /** Reads the whole state as one paced batch; live when the preset query was answered. */
  #enterSyncing(): void {
    this.#leave();
    this.#setState('syncing');
    const token = this.#token;
    const batch: Request[] = [
      ...(this.#firmwareRead ? [] : [{ type: 'firmware' } as const]),
      { type: 'preset' },
      ...this.#presetBatch(),
    ];
    let left = batch.length;
    let presetAnswered = false;
    for (const request of batch) {
      this.#queue.query(request, PRIORITY.sync, {
        onReply: (reply) => {
          if (token !== this.#token) return;
          if (reply) {
            this.#apply(request, reply);
            if (request.type === 'preset' && reply.kind === 'presetName') {
              presetAnswered = true;
            }
            if (request.type === 'firmware') this.#firmwareRead = true;
          }
          if (--left > 0) return;
          if (presetAnswered) this.#enterLive();
          else this.#lostContact();
        },
      });
    }
  }

  /** What changes with the preset: scene, scene names, blocks, tempo, looper. */
  #presetBatch(): Request[] {
    const names: Request[] = [];
    for (let scene = 0; scene < this.profile.sceneCount; scene++) {
      names.push({ type: 'sceneName', scene });
    }
    return [{ type: 'scene' }, ...names, { type: 'status' }, { type: 'tempo' }, { type: 'looper' }];
  }

  #enterLive(): void {
    this.#leave();
    this.#misses = 0;
    this.#setState('live');
    this.#updateMode();
    this.#every(
      () => (this.#mode === 'realtime' ? this.options.realtimePollMs : this.options.pollMs),
      () => {
        this.#updateMode();
        this.#poll();
      },
    );
    this.#every(
      () => this.options.slowPollMs,
      () => {
        this.#query({ type: 'tempo' }, PRIORITY.sync);
        this.#query({ type: 'looper' }, PRIORITY.sync);
      },
    );
  }

  #poll(): void {
    const token = this.#token;
    if (!this.#queue.has({ type: 'preset' })) {
      this.#queue.query({ type: 'preset' }, PRIORITY.sync, {
        onReply: (reply) => {
          if (token !== this.#token) return;
          if (reply) {
            this.#misses = 0;
            this.#apply({ type: 'preset' }, reply);
          } else if (++this.#misses >= this.options.staleAfterMisses) {
            this.#lostContact();
          }
        },
      });
    }
    this.#query({ type: 'scene' }, PRIORITY.sync);
    this.#query({ type: 'status' }, PRIORITY.sync);
  }

  /** Queues a read whose reply goes to the store (unless the state has moved on). */
  #query(request: Request, priority: Priority): void {
    const token = this.#token;
    this.#queue.query(request, priority, {
      onReply: (reply) => {
        if (reply && token === this.#token) this.#apply(request, reply);
      },
    });
  }

  /** No answer: stale if we had a picture of the unit, still probing if not. */
  #lostContact(): void {
    this.#failAll('connection lost');
    this.store.live.reset();
    this.#enterProbing(this.#preset ? 'stale' : 'probing');
  }

  #updateMode(): void {
    const { updates, pushInput, beatTimeoutMs } = this.options;
    const beatAt = this.store.live.beatAt;
    const beating = beatAt !== undefined && this.#clock.now() - beatAt <= beatTimeoutMs;
    const mode: UpdatesMode =
      pushInput !== undefined && (updates === 'realtime' || (updates === 'auto' && beating))
        ? 'realtime'
        : 'polling';
    if (mode === this.#mode) return;
    this.#mode = mode;
    this.emit('mode', mode);
  }

  // --- preset changes ---------------------------------------------------------------------

  /**
   * Runs after every applied reply: compares the preset the unit reports with the last one, and
   * on a change (another preset loaded, or the current one renamed) rolls back the writes in
   * flight, clears the block states and reads what depends on the preset.
   */
  #checkPreset(): void {
    const number = this.store.deviceValue(T.presetNumber);
    const name = this.store.deviceValue(T.presetName);
    if (typeof number !== 'number' || typeof name !== 'string') return;
    const before = this.#preset;
    this.#preset = { number, name };
    if (!before || this.#state !== 'live') return;
    if (before.number === number && before.name === name) return;
    for (const [key, write] of [...this.#pending]) {
      if (write.target.scope !== 'preset') this.#fail(key, 'preset changed');
    }
    this.store.removeWhere(isBlockState);
    for (const request of this.#presetBatch()) this.#query(request, PRIORITY.confirm);
    this.emit('presetChanged', number);
  }

  // --- commands ---------------------------------------------------------------------------

  /** Selects scene 0 to 7. False, changing nothing, unless live. */
  setScene(scene: number): boolean {
    if (!Number.isInteger(scene) || scene < 0 || scene >= this.profile.sceneCount) {
      throw new RangeError(`scene must be 0 to ${String(this.profile.sceneCount - 1)}`);
    }
    return this.#write(T.scene, scene, { type: 'setScene', scene });
  }

  setBypass(block: number, bypassed: boolean): boolean {
    return this.#write(T.bypassed(block), bypassed, { type: 'setBypass', block, bypassed });
  }

  /** Flips a block's bypass from what the store shows. False when the block is unknown. */
  toggleBypass(block: number): boolean {
    const now = this.store.value(T.bypassed(block));
    return typeof now === 'boolean' && this.setBypass(block, !now);
  }

  /** Channel 0 to 3 (A to D), within what the block has. */
  setChannel(block: number, channel: number): boolean {
    const channels = this.store.value(T.channels(block));
    const max = typeof channels === 'number' && channels > 0 ? channels : 4;
    if (!Number.isInteger(channel) || channel < 0 || channel >= max) {
      throw new RangeError(`channel must be 0 to ${String(max - 1)}`);
    }
    return this.#write(T.channel(block), channel, { type: 'setChannel', block, channel });
  }

  setTempo(bpm: number): boolean {
    return this.#write(T.tempo, bpm, { type: 'setTempo', bpm });
  }

  /** Loads a preset (0-based) with bank select and program change. */
  selectPreset(preset: number): boolean {
    if (!Number.isInteger(preset) || preset < 0 || preset >= this.profile.presetCount) {
      throw new RangeError(`preset must be 0 to ${String(this.profile.presetCount - 1)}`);
    }
    return this.#write(T.presetNumber, preset, {
      type: 'selectPreset',
      preset,
      midiChannel: this.options.midiChannel,
    });
  }

  tapTempo(): boolean {
    return this.#fire({ type: 'tapTempo' }, { type: 'tempo' });
  }

  setTuner(on: boolean): boolean {
    return this.#fire({ type: 'setTuner', on }, undefined);
  }

  looperPress(button: LooperButton): boolean {
    return this.#fire({ type: 'looperPress', button }, { type: 'looper' });
  }

  /** A command with no pending value; `refresh` is read shortly after. */
  #fire(command: Command, refresh: Request | undefined): boolean {
    if (this.#state !== 'live') return false;
    this.#queue.command(command);
    if (refresh) {
      const token = this.#token;
      this.#after(this.options.confirmDelayMs, () => {
        if (token === this.#token) this.#query(refresh, PRIORITY.confirm);
      });
    }
    return true;
  }

  #write(target: Target, value: Value, command: Command): boolean {
    if (this.#state !== 'live') return false;
    const key = keyOf(target);
    this.#clearPending(key);
    const seq = ++this.#seq;
    const write: PendingWrite = { target, value, seq, timers: [] };
    this.#pending.set(key, write);
    this.store.setPending(target, value);
    this.#queue.command(command, (sent) => {
      if (this.#pending.get(key)?.seq !== seq) return;
      if (!sent) {
        this.#fail(key, 'not sent');
        return;
      }
      const delay =
        target.scope === 'preset' ? this.options.presetConfirmDelayMs : this.options.confirmDelayMs;
      write.timers.push(
        this.#clock.setTimeout(() => {
          this.#confirm(key, seq);
        }, delay),
      );
    });
    return true;
  }

  #confirm(key: Key, seq: number): void {
    const write = this.#pending.get(key);
    if (write?.seq !== seq) return;
    const request = confirmRequestFor(write.target);
    if (!request) return;
    const token = this.#token;
    this.#queue.query(request, PRIORITY.confirm, {
      onSent: () => {
        if (this.#pending.get(key)?.seq !== seq) return;
        this.store.awaitReply(write.target);
        write.timers.push(
          this.#clock.setTimeout(() => {
            if (this.#pending.get(key)?.seq === seq) this.#fail(key, 'no confirmation');
          }, this.options.confirmTimeoutMs),
        );
      },
      onReply: (reply) => {
        if (reply && token === this.#token) this.#apply(request, reply);
      },
    });
    // A scene brings its own bypass states and channels: read them now, not at the next poll
    // (a second away in Real time), so a block key tapped next toggles what the unit has.
    if (key === keyOf(T.scene)) this.#query({ type: 'status' }, PRIORITY.confirm);
  }

  /** Clears the writes the last reply settled; then checks for a preset change. */
  #settle(): void {
    for (const [key, write] of [...this.#pending]) {
      if (!this.store.isPending(write.target)) this.#clearPending(key);
    }
    this.#checkPreset();
  }

  #clearPending(key: Key): void {
    const write = this.#pending.get(key);
    if (!write) return;
    for (const t of write.timers) this.#clock.clearTimeout(t);
    this.#pending.delete(key);
  }

  #fail(key: Key, reason: string): void {
    const write = this.#pending.get(key);
    if (!write) return;
    this.#clearPending(key);
    if (this.store.rollback(write.target)) {
      this.emit('commandFailed', write.target, write.value, reason);
    }
  }

  #failAll(reason: string): void {
    for (const key of [...this.#pending.keys()]) this.#fail(key, reason);
  }

  #send(bytes: Uint8Array): boolean {
    const sent = this.#link.send(bytes);
    if (sent) this.emit('traffic', { dir: 'out', bytes });
    return sent;
  }
}
