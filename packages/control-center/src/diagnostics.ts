// Diagnostics of the MIDI connection for the Control Center: a log of the last messages in both
// directions, named and decoded, and the counters and times the Setup Assistant (setup.ts)
// judges the setup by. The unit cannot be asked how it is set up, so every check reads the
// traffic: replies to our requests, the tempo beat and program changes on the 5-pin input
// (Send Realtime SysEx, Send MIDI PC), and whether the unit followed a preset select (its MIDI
// channel).

import type { Traffic } from '@riglight/axefx';
import type { ConnectionSettings, RigConnection } from '@riglight/deck';
import {
  decodeMessage,
  describeMessage,
  FN,
  hex,
  splitMessages,
  type Message,
} from '@riglight/midi';
import { keyOf, T, type ConnectionState, type RigStore, type Target } from '@riglight/model';

export type PacketDirection = 'in' | 'out';

export interface PacketEntry {
  /** Running number since the plugin started: the page asks for everything after one. */
  readonly n: number;
  /** Wall-clock time, ms since 1970. */
  readonly at: number;
  readonly dir: PacketDirection;
  /** What the message is, e.g. "Scene", "Program Change", "Tempo beat". */
  readonly name: string;
  /** The bytes in hex, long ones shortened. */
  readonly bytes: string;
  /** What it says, e.g. `scene 3`, `preset 123 "Plexi"`. */
  readonly note: string;
  /** Came in on the 5-pin input. */
  readonly push: boolean;
  /** A poll the plugin sends on its own (preset, scene and blocks every 250 ms), or its reply. */
  readonly poll: boolean;
  /** An incoming message the plugin did not use: Axe-Edit's traffic, a late reply. */
  readonly ignored: boolean;
}

/** Function names, as the log and the page show them. */
const NAMES: Readonly<Record<number, string>> = {
  [FN.firmware]: 'Firmware',
  [FN.bypass]: 'Block bypass',
  [FN.channel]: 'Block channel',
  [FN.scene]: 'Scene',
  [FN.presetName]: 'Preset name',
  [FN.sceneName]: 'Scene name',
  [FN.looper]: 'Looper',
  [FN.tempoTap]: 'Tap tempo',
  [FN.tuner]: 'Tuner',
  [FN.status]: 'Status dump',
  [FN.tempo]: 'Tempo',
  0x01: 'Editor (Axe-Edit)',
};

/** The functions the plugin polls on its own while live. */
const POLLED = new Set<number>([FN.presetName, FN.scene, FN.status, FN.tempo, FN.looper]);

const MAX_BYTES = 14;

function bytesText(bytes: Uint8Array): string {
  if (bytes.length <= MAX_BYTES) return hex(bytes);
  return `${hex(bytes.subarray(0, MAX_BYTES - 1))} … ${hex(bytes.subarray(bytes.length - 1))}`;
}

const fnName = (fn: number): string =>
  NAMES[fn] ?? `Function ${fn.toString(16).toUpperCase().padStart(2, '0')}`;

/** Functions the plugin only ever asks with (by number, or with no data at all). */
const READ_ONLY = new Set<number>([FN.presetName, FN.sceneName, FN.status, FN.firmware]);

/**
 * A request the plugin sends, not a command: a read-only function, or data that ends in 7F
 * (`0C 7F`, `0A id id 7F`). Frames are F0 00 01 74 model fn data… checksum F7.
 */
function isQuery(bytes: Uint8Array, fn: number): boolean {
  return READ_ONLY.has(fn) || (bytes.length >= 9 && bytes[bytes.length - 3] === 0x7f);
}

interface Described {
  readonly name: string;
  readonly note: string;
  readonly fn?: number;
  readonly message?: Message;
}

/** Names one MIDI message (SysEx from the unit, or a channel message). */
export function describe(bytes: Uint8Array, dir: PacketDirection): Described {
  const status = bytes[0] ?? 0;
  if (status !== 0xf0) {
    const channel = (status & 0x0f) + 1;
    switch (status & 0xf0) {
      case 0xc0:
        return {
          name: 'Program Change',
          note: `program ${String(bytes[1] ?? 0)}, channel ${String(channel)}`,
        };
      case 0xb0:
        return bytes[1] === 0
          ? {
              name: 'Bank select',
              note: `bank ${String(bytes[2] ?? 0)}, channel ${String(channel)}`,
            }
          : {
              name: 'Control Change',
              note: `CC ${String(bytes[1] ?? 0)} = ${String(bytes[2] ?? 0)}, channel ${String(channel)}`,
            };
      default:
        return { name: 'MIDI', note: '' };
    }
  }
  const fn = bytes[5];
  if (bytes.length < 7 || fn === undefined) return { name: 'SysEx', note: '' };
  const name = fnName(fn);
  if (dir === 'out') {
    if (fn === FN.tempoTap) return { name, note: 'tap', fn };
    if (fn === FN.tuner) return { name, note: bytes[6] === 1 ? 'on' : 'off', fn };
    if (isQuery(bytes, fn)) return { name, note: 'query', fn };
  }
  const message = decodeMessage(bytes);
  if (message === undefined) return { name: 'SysEx', note: 'not Fractal', fn };
  if (message.kind === 'unknown')
    return { name, note: `${String(message.payload.length)} bytes`, fn };
  return { name, note: describeMessage(message), fn, message };
}

/** The last `capacity` messages, oldest first. */
export class PacketLog {
  readonly capacity: number;
  private entries: PacketEntry[] = [];
  private next = 1;

  constructor(capacity = 500) {
    this.capacity = capacity;
  }

  /** Number of the newest entry (0: none yet). */
  get last(): number {
    return this.next - 1;
  }

  add(entry: Omit<PacketEntry, 'n'>): void {
    this.entries.push({ ...entry, n: this.next++ });
    if (this.entries.length > this.capacity) {
      this.entries.splice(0, this.entries.length - this.capacity);
    }
  }

  /** Entries after number `n`, oldest first. */
  since(n = 0): PacketEntry[] {
    if (n <= 0) return [...this.entries];
    const i = this.entries.findIndex((e) => e.n > n);
    return i < 0 ? [] : this.entries.slice(i);
  }

  clear(): void {
    this.entries = [];
  }
}

/** How a preset select went: the unit loaded the preset, or it did not follow. */
export type SelectOutcome = 'ok' | 'failed';

export interface ConnectionReport {
  /** The port names as set; undefined: found by name. */
  readonly output?: string | undefined;
  readonly input?: string | undefined;
  /** The 5-pin input in use (set, or the dev build's simulated one). */
  readonly pushInput?: string | undefined;
  readonly midiChannel: number;
  readonly updates: ConnectionSettings['updates'];
  /** Polling or Real time now; undefined while not connected. */
  readonly mode?: 'polling' | 'realtime' | undefined;
  /** The ports open now. */
  readonly open?: { readonly output: string; readonly inputs: readonly string[] } | undefined;
  /** The 5-pin input is open. */
  readonly pushOpen: boolean;
  /** Why the ports are not open, e.g. "No Axe-Fx port". */
  readonly problem?: string | undefined;
  /** The ports the system has now. */
  readonly ports: { readonly inputs: readonly string[]; readonly outputs: readonly string[] };
  readonly link: ConnectionState;
  /** How long the link has been in its state, ms. */
  readonly linkForMs: number;
  /** "Axe-Fx III". */
  readonly model: string;
  readonly firmware?: string | undefined;
  readonly preset?: { readonly number: number; readonly name: string } | undefined;
  readonly scene?: number | undefined;
  readonly blocks: number;
  /** Values in the store. */
  readonly values: number;
  readonly tx: { readonly messages: number; readonly lastAgoMs?: number | undefined };
  readonly rx: {
    readonly used: number;
    readonly ignored: number;
    readonly lastAgoMs?: number | undefined;
  };
  /** Reply times of the last requests, ms. */
  readonly reply?: { readonly median: number; readonly max: number } | undefined;
  /** Writes the unit did not confirm. */
  readonly failed: number;
  /** What came in on the 5-pin input. */
  readonly push: {
    readonly beats: number;
    readonly tuner: number;
    readonly programChanges: number;
    readonly lastBeatAgoMs?: number | undefined;
  };
  /** Preset selects sent from here, and how the last one went. */
  readonly selects: {
    readonly sent: number;
    readonly ok: number;
    readonly failed: number;
    readonly last?: SelectOutcome | undefined;
  };
}

const ago = (now: number, at: number | undefined): number | undefined =>
  at === undefined ? undefined : Math.max(0, now - at);

const REPLY_SAMPLES = 200;

export interface DiagnosticsOptions {
  /** Messages kept in the log (default 500). */
  readonly capacity?: number;
  /** Wall clock (default Date.now). */
  readonly now?: () => number;
}

/** Follows the plugin's RigConnection; the counters start again with each new connection. */
export class Diagnostics {
  readonly log: PacketLog;
  private readonly now: () => number;
  private rig: RigConnection | undefined;
  private detachers: (() => void)[] = [];
  private link: ConnectionState = 'idle';
  private linkSince = 0;
  private txMessages = 0;
  private lastTxAt: number | undefined;
  private rxUsed = 0;
  private rxIgnored = 0;
  private lastRxAt: number | undefined;
  /** When the request in flight went out (for reply times). */
  private requestAt: number | undefined;
  private replyTimes: number[] = [];
  private failed = 0;
  private beats = 0;
  private tuner = 0;
  private programChanges = 0;
  private lastBeatAt: number | undefined;
  private bank = 0;
  /** The preset the last select asked for, until the unit loaded it or the write failed. */
  private selecting: number | undefined;
  private selectsSent = 0;
  private selectsOk = 0;
  private selectsFailed = 0;
  private lastSelect: SelectOutcome | undefined;

  constructor(options: DiagnosticsOptions = {}) {
    this.log = new PacketLog(options.capacity);
    this.now = options.now ?? Date.now;
  }

  /** Follows a RigConnection until detach(). */
  attach(rig: RigConnection): void {
    this.detach();
    this.rig = rig;
    this.reset();
    const onConfigure = (): void => {
      this.reset();
    };
    const onTraffic = (t: Traffic): void => {
      this.traffic(t);
    };
    const onFailed = (target: Target): void => {
      this.failed++;
      if (keyOf(target) === keyOf(T.presetNumber) && this.selecting !== undefined) {
        this.selecting = undefined;
        this.selectsFailed++;
        this.lastSelect = 'failed';
      }
    };
    const unsubscribe = rig.store.subscribe(() => {
      this.storeChanged(rig.store);
    });
    rig.on('configure', onConfigure);
    rig.on('traffic', onTraffic);
    rig.on('commandFailed', onFailed);
    this.detachers = [
      unsubscribe,
      () => rig.off('configure', onConfigure),
      () => rig.off('traffic', onTraffic),
      () => rig.off('commandFailed', onFailed),
    ];
  }

  detach(): void {
    for (const d of this.detachers) d();
    this.detachers = [];
    this.rig = undefined;
  }

  private reset(): void {
    this.link = this.rig?.store.connection ?? 'idle';
    this.linkSince = this.now();
    this.txMessages = this.rxUsed = this.rxIgnored = this.failed = 0;
    this.beats = this.tuner = this.programChanges = 0;
    this.selectsSent = this.selectsOk = this.selectsFailed = 0;
    this.lastTxAt = this.lastRxAt = this.requestAt = this.lastBeatAt = undefined;
    this.selecting = undefined;
    this.lastSelect = undefined;
    this.replyTimes = [];
  }

  private storeChanged(store: RigStore): void {
    if (store.connection !== this.link) {
      this.link = store.connection;
      this.linkSince = this.now();
    }
    // A select settles when the unit's answer to the confirming query arrived: it loaded the
    // preset, or it reports the one it had (another MIDI channel). A select that could not be
    // confirmed at all fails in onFailed.
    if (this.selecting === undefined || store.isPending(T.presetNumber)) return;
    const loaded = store.deviceValue(T.presetNumber) === this.selecting;
    this.selecting = undefined;
    if (loaded) this.selectsOk++;
    else this.selectsFailed++;
    this.lastSelect = loaded ? 'ok' : 'failed';
  }

  private traffic(t: Traffic): void {
    const at = this.now();
    // A preset select is a bank select and a program change in one buffer: log them apart.
    for (const bytes of splitMessages(t.bytes)) this.message(t, bytes, at);
  }

  private message(t: Traffic, bytes: Uint8Array, at: number): void {
    const push = t.dir === 'in' && t.port !== undefined && t.port === this.rig?.pushInputName;
    const d = describe(bytes, t.dir);
    const status = bytes[0] ?? 0;
    if (t.dir === 'out') {
      this.txMessages++;
      this.lastTxAt = at;
      if (status === 0xf0 && d.fn !== FN.tempoTap && d.fn !== FN.tuner) this.requestAt = at;
      if ((status & 0xf0) === 0xb0 && bytes[1] === 0) this.bank = bytes[2] ?? 0;
      if ((status & 0xf0) === 0xc0) {
        this.selectsSent++;
        this.selecting = this.bank * 128 + (bytes[1] ?? 0);
      }
    } else {
      this.lastRxAt = at;
      if (t.used === true) {
        this.rxUsed++;
        if (!push && this.requestAt !== undefined) {
          this.replyTimes.push(at - this.requestAt);
          if (this.replyTimes.length > REPLY_SAMPLES) this.replyTimes.shift();
          this.requestAt = undefined;
        }
      } else this.rxIgnored++;
      if (push) {
        if (d.message?.kind === 'tempoBeat') {
          this.beats++;
          this.lastBeatAt = at;
        } else if (d.message?.kind === 'tuner') this.tuner++;
        else if ((status & 0xf0) === 0xc0) this.programChanges++;
      }
    }
    this.log.add({
      at,
      dir: t.dir,
      name: d.name,
      bytes: bytesText(bytes),
      note: d.note,
      push,
      poll: d.fn !== undefined && POLLED.has(d.fn) && this.isPolling(d, t.dir),
      ignored: t.dir === 'in' && t.used !== true,
    });
  }

  /** A query of a polled function, or a reply to one, while nothing else is going on. */
  private isPolling(d: Described, dir: PacketDirection): boolean {
    if (this.link !== 'live') return false;
    return dir === 'out' ? d.note === 'query' : true;
  }

  /** Everything the Setup Assistant and the Connection page show. */
  report(): ConnectionReport {
    const now = this.now();
    const rig = this.rig;
    const store = rig?.store;
    const s = rig?.connectionSettings;
    const pushInput = rig?.pushInputName;
    const open = rig?.openPorts;
    const number = store?.deviceValue(T.presetNumber);
    const name = store?.deviceValue(T.presetName);
    const scene = store?.deviceValue(T.scene);
    const firmware = store?.deviceValue(T.firmware);
    let blocks = 0;
    if (store) {
      for (const e of store.entries()) {
        if (e.target.scope === 'block' && e.target.field === 'bypassed') blocks++;
      }
    }
    const sorted = [...this.replyTimes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    return {
      output: s?.output,
      input: s?.input,
      pushInput,
      midiChannel: s?.midiChannel ?? 1,
      updates: s?.updates ?? 'auto',
      mode: rig?.mode,
      open,
      pushOpen: pushInput !== undefined && open?.inputs.includes(pushInput) === true,
      problem: rig?.problem,
      ports: rig?.listPorts() ?? { inputs: [], outputs: [] },
      link: store?.connection ?? 'idle',
      linkForMs: Math.max(0, now - this.linkSince),
      model: rig?.profile.model ?? 'Axe-Fx III',
      firmware: typeof firmware === 'string' ? firmware : undefined,
      preset: typeof number === 'number' && typeof name === 'string' ? { number, name } : undefined,
      scene: typeof scene === 'number' ? scene : undefined,
      blocks,
      values: store?.size ?? 0,
      tx: { messages: this.txMessages, lastAgoMs: ago(now, this.lastTxAt) },
      rx: { used: this.rxUsed, ignored: this.rxIgnored, lastAgoMs: ago(now, this.lastRxAt) },
      reply:
        median === undefined
          ? undefined
          : { median: Math.round(median * 10) / 10, max: sorted[sorted.length - 1] ?? median },
      failed: this.failed,
      push: {
        beats: this.beats,
        tuner: this.tuner,
        programChanges: this.programChanges,
        lastBeatAgoMs: ago(now, this.lastBeatAt),
      },
      selects: {
        sent: this.selectsSent,
        ok: this.selectsOk,
        failed: this.selectsFailed,
        last: this.lastSelect,
      },
    };
  }
}
