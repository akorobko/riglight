// The Simulator: a SimUnit with time, ports and wires. It plugs into the device end of a link
// (the in-process loopback for tests, or the bridge server for `npm run sim`) and adds:
// - reply timing like the hardware (timing.ts), first in, first out, as on a USB cable;
// - the 5-pin MIDI Out, wired to a MIDI interface's input when `din` names one: the tempo beat
//   and the tuner while Send Realtime SysEx is on, a program change on preset loads while Send
//   MIDI PC is on (doc; USB carries none of it, seen);
// - Axe-Edit sharing the port (editor.ts);
// - faults: unplugging the cable, a power cycle with a boot period, a boot-time flood that
//   resets the unit's MIDI settings (inferred from a forum report), lost messages, slow or no
//   replies.

import { EventEmitter } from 'node:events';
import {
  encodeMessage,
  MODEL,
  systemClock,
  type Clock,
  type Loopback,
  type MidiPorts,
  type Unsubscribe,
} from '@riglight/midi';
import {
  EDITOR_47,
  EDITOR_HELLO,
  EDITOR_HELLO_GAP_MS,
  EDITOR_INTERVAL_MS,
  EDITOR_STREAM,
} from './editor.ts';
import { tunerReading, type TunerSignal } from './signals.ts';
import { DEFAULT_SETTINGS, loadPreset, type SimState } from './state.ts';
import {
  checkFaults,
  LATENCY,
  NO_FAULTS,
  sampleLatency,
  seededRandom,
  type Faults,
  type LatencyName,
  type LatencyQuantiles,
} from './timing.ts';
import { SimUnit, type Emission, type Handled, type UnitOptions } from './unit.ts';
import { demoState } from './rigs.ts';
import type { LooperButton } from '@riglight/midi';

/** The device end the simulator plugs into. */
export interface DeviceLink {
  /** Sends a message to the host's input port of that name. */
  send(bytes: Uint8Array, port: string): void;
  /** Called with every message a host sends to the unit's output port. */
  onMessage(listener: (bytes: Uint8Array) => void): Unsubscribe;
  /** The ports the host's computer lists now. */
  setPorts(ports: MidiPorts): void;
}

/** The loopback's device end as a link: the ports are the host's port list. */
export function loopbackLink(loop: Loopback): DeviceLink {
  return {
    send: (bytes, port) => {
      loop.device.send(bytes, port);
    },
    onMessage: (listener) => loop.device.onMessage(listener),
    setPorts: (ports) => {
      loop.host.ports = { inputs: [...ports.inputs], outputs: [...ports.outputs] };
    },
  };
}

/** The unit's USB port name per model (seen for the Axe-Fx III on macOS; FM3 and FM9 inferred). */
export function usbPortName(model: number): string {
  if (model === MODEL.fm3) return 'FM3';
  if (model === MODEL.fm9) return 'FM9';
  return 'Axe-Fx III';
}

/** The default name for the MIDI interface the 5-pin Out is wired to. */
export const DIN_PORT = 'USB MIDI Interface';

export interface SimulatorOptions {
  readonly state?: SimState;
  readonly unit?: UnitOptions;
  readonly clock?: Clock;
  /** The unit's USB port name (default from the model). */
  readonly usbPort?: string;
  /** The input port of a MIDI interface wired to the unit's 5-pin Out; undefined: not wired. */
  readonly din?: string;
  /** Other devices' ports the computer lists too. */
  readonly otherPorts?: MidiPorts;
  /** Reply timing (default `usb`, as measured). */
  readonly latency?: LatencyName | LatencyQuantiles;
  /** Seed for latency and faults (default 1). */
  readonly seed?: number;
  readonly faults?: Partial<Faults>;
  /** How long the unit answers nothing after power on (default 2000 ms, inferred). */
  readonly bootMs?: number;
  /** Messages received while booting that count as a flood and reset its MIDI settings (default 10, inferred). */
  readonly floodLimit?: number;
  /** Tuner push interval on the 5-pin Out (default 50 ms, inferred). */
  readonly tunerIntervalMs?: number;
  readonly tunerSignal?: TunerSignal;
  /** Start switched off; powerOn() boots it (default false: on and booted). */
  readonly off?: boolean;
}

export interface SimulatorEvents {
  /** A message from a host, and what the unit made of it (not emitted while off or booting). */
  rx: [bytes: Uint8Array, handled: Handled];
  /** A message left the unit, on the named host input port. */
  tx: [bytes: Uint8Array, port: string];
  /** The boot-time flood reset the unit's MIDI settings. */
  globalsReset: [];
  /** Powered on (booting) or off. */
  power: [on: boolean];
  /** The unit finished booting and answers. */
  ready: [];
}

export interface SimulatorStats {
  received: number;
  ignored: number;
  sent: number;
  droppedRequests: number;
  droppedReplies: number;
  /** Messages received while booting. */
  duringBoot: number;
}

export class Simulator extends EventEmitter<SimulatorEvents> {
  readonly unit: SimUnit;
  readonly usbPort: string;
  readonly din: string | undefined;
  readonly stats: SimulatorStats = {
    received: 0,
    ignored: 0,
    sent: 0,
    droppedRequests: 0,
    droppedReplies: 0,
    duringBoot: 0,
  };
  /** True once a boot-time flood reset the MIDI settings (until the next reset() of this flag). */
  globalsWereReset = false;
  tunerSignal: TunerSignal;
  readonly #link: DeviceLink;
  readonly #clock: Clock;
  readonly #otherPorts: MidiPorts;
  readonly #latency: LatencyQuantiles;
  readonly #random: () => number;
  readonly #bootMs: number;
  readonly #floodLimit: number;
  readonly #tunerIntervalMs: number;
  #faults: Faults;
  #powered: boolean;
  #booting = false;
  #plugged = true;
  #editor = false;
  /** Bumped when the USB link goes or comes back: replies in flight on an older one are lost. */
  #usbSession = 0;
  /** Bumped when the beat and tuner loops restart (power). */
  #loopGen = 0;
  /** Bumped when the editor connects or goes. */
  #editorGen = 0;
  #lastUsbAt = 0;
  #tunerOnAt: number | undefined;
  #timers = new Set<unknown>();
  readonly #unsubscribe: Unsubscribe;

  constructor(link: DeviceLink, options: SimulatorOptions = {}) {
    super();
    this.#link = link;
    this.#clock = options.clock ?? systemClock;
    const state = options.state ?? demoState();
    this.unit = new SimUnit(state, options.unit);
    this.usbPort = options.usbPort ?? usbPortName(state.model);
    this.din = options.din;
    this.#otherPorts = options.otherPorts ?? { inputs: [], outputs: [] };
    const latency = options.latency ?? 'usb';
    this.#latency = typeof latency === 'string' ? LATENCY[latency] : latency;
    this.#random = seededRandom(options.seed ?? 1);
    this.#faults = checkFaults({ ...NO_FAULTS, ...options.faults });
    this.#bootMs = options.bootMs ?? 2000;
    this.#floodLimit = options.floodLimit ?? 10;
    this.#tunerIntervalMs = options.tunerIntervalMs ?? 50;
    this.tunerSignal = options.tunerSignal ?? 'tuning';
    this.#powered = options.off !== true;
    this.#unsubscribe = link.onMessage((bytes) => {
      this.#receive(bytes);
    });
    this.#publishPorts();
    if (this.#powered) this.#startLoops();
  }

  get state(): SimState {
    return this.unit.state;
  }

  get powered(): boolean {
    return this.#powered;
  }

  get booting(): boolean {
    return this.#booting;
  }

  get plugged(): boolean {
    return this.#plugged;
  }

  get editorOpen(): boolean {
    return this.#editor;
  }

  get faults(): Faults {
    return this.#faults;
  }

  /** The ports the computer lists now. */
  ports(): MidiPorts {
    const usb = this.#usbPresent ? [this.usbPort] : [];
    const din = this.din === undefined ? [] : [this.din];
    return {
      inputs: [...usb, ...din, ...this.#otherPorts.inputs],
      outputs: [...usb, ...this.#otherPorts.outputs],
    };
  }

  /** Changes some faults; the rest stay. */
  setFaults(f: Partial<Faults>): void {
    this.#faults = checkFaults({ ...this.#faults, ...f });
  }

  // --- cable and power ------------------------------------------------------------------

  /** Pulls the USB cable: the port disappears, replies in flight are lost. */
  unplug(): void {
    if (!this.#plugged) return;
    this.#plugged = false;
    this.#usbSession++;
    this.#editorGen++;
    this.#publishPorts();
  }

  plug(): void {
    if (this.#plugged) return;
    this.#plugged = true;
    this.#usbSession++;
    this.#publishPorts();
    if (this.#editor && !this.#booting) this.#startEditor();
  }

  /** Switches the unit off: the USB port disappears, the 5-pin Out goes quiet. */
  powerOff(): void {
    if (!this.#powered) return;
    this.#powered = false;
    this.#booting = false;
    this.#usbSession++;
    this.#loopGen++;
    this.#editorGen++;
    this.#clearTimers();
    this.#publishPorts();
    this.emit('power', false);
  }

  /**
   * Switches the unit on. The port appears at once (inferred) and the unit answers nothing for
   * `bootMs`; more than `floodLimit` messages in that time reset its MIDI settings, as reported
   * on the forum. It comes up on the last preset, without unsaved edits.
   */
  powerOn(): void {
    if (this.#powered) return;
    const s = this.state;
    loadPreset(s, s.preset);
    s.tuner = false;
    s.looper = 0;
    this.#powered = true;
    this.#booting = true;
    this.stats.duringBoot = 0;
    this.#usbSession++;
    this.#publishPorts();
    this.emit('power', true);
    const gen = this.#loopGen;
    this.#after(this.#bootMs, () => {
      if (gen !== this.#loopGen) return;
      this.#booting = false;
      this.#startLoops();
      if (this.#editor && this.#plugged) this.#startEditor();
      this.emit('ready');
    });
  }

  /** Power cycle: off, `offMs` later on again. */
  restart(offMs = 1000): void {
    this.powerOff();
    this.#after(offMs, () => {
      this.powerOn();
    });
  }

  /** Opens or quits Axe-Edit III on the computer: its traffic arrives on the shared USB input. */
  editor(open: boolean): void {
    if (open === this.#editor) return;
    this.#editor = open;
    this.#editorGen++;
    if (open && this.#usbPresent && !this.#booting) this.#startEditor();
  }

  /** Changes made on the unit's front panel. Nothing is sent over USB (seen). */
  readonly front = {
    loadPreset: (preset: number): void => {
      this.#emitAll(this.unit.front.loadPreset(preset));
    },
    scene: (scene: number): void => {
      this.unit.front.scene(scene);
    },
    bypass: (block: number, bypassed?: boolean): void => {
      this.unit.front.bypass(block, bypassed);
    },
    channel: (block: number, channel: number): void => {
      this.unit.front.channel(block, channel);
    },
    tempo: (bpm: number): void => {
      this.unit.front.tempo(bpm);
    },
    tap: (): void => {
      this.unit.front.tap(this.#clock.now());
    },
    tuner: (on: boolean): void => {
      this.unit.front.tuner(on);
    },
    looper: (button: LooperButton): void => {
      this.unit.front.looper(button);
    },
    renamePreset: (name: string): void => {
      this.unit.front.renamePreset(name);
    },
  };

  /** Stops every timer and unplugs from the link. */
  dispose(): void {
    this.#usbSession++;
    this.#loopGen++;
    this.#editorGen++;
    this.#clearTimers();
    this.#unsubscribe();
  }

  // --- internals ------------------------------------------------------------------------

  get #usbPresent(): boolean {
    return this.#powered && this.#plugged;
  }

  #publishPorts(): void {
    this.#link.setPorts(this.ports());
  }

  #after(ms: number, fn: () => void): void {
    const handle = this.#clock.setTimeout(() => {
      this.#timers.delete(handle);
      fn();
    }, ms);
    this.#timers.add(handle);
  }

  #clearTimers(): void {
    for (const t of this.#timers) this.#clock.clearTimeout(t);
    this.#timers.clear();
  }

  #receive(bytes: Uint8Array): void {
    if (!this.#usbPresent) return;
    if (this.#booting) {
      this.stats.duringBoot++;
      if (this.stats.duringBoot > this.#floodLimit && !this.globalsWereReset) {
        this.globalsWereReset = true;
        this.state.settings = { ...DEFAULT_SETTINGS };
        this.emit('globalsReset');
      }
      return;
    }
    if (this.#faults.silent) return;
    if (this.#faults.dropRequests > 0 && this.#random() < this.#faults.dropRequests) {
      this.stats.droppedRequests++;
      return;
    }
    this.stats.received++;
    const { out, handled } = this.unit.receive(bytes, this.#clock.now());
    if (handled.kind === 'ignored') this.stats.ignored++;
    this.emit('rx', bytes, handled);
    for (const e of out) {
      if (
        e.jack === 'usb' &&
        this.#faults.dropReplies > 0 &&
        this.#random() < this.#faults.dropReplies
      ) {
        this.stats.droppedReplies++;
        continue;
      }
      this.#emit(e);
    }
  }

  #emitAll(out: readonly Emission[]): void {
    for (const e of out) this.#emit(e);
  }

  /** Sends one message: USB replies after the reply time, in order; 5-pin at once. */
  #emit(e: Emission): void {
    if (e.jack === 'din') {
      this.#sendDin(e.bytes);
      return;
    }
    const now = this.#clock.now();
    const delay = sampleLatency(this.#latency, this.#random()) + this.#faults.extraLatencyMs;
    const at = Math.max(now + delay, this.#lastUsbAt);
    this.#lastUsbAt = at;
    const session = this.#usbSession;
    this.#after(at - now, () => {
      if (session === this.#usbSession) this.#sendUsb(e.bytes);
    });
  }

  #sendUsb(bytes: Uint8Array): void {
    if (!this.#usbPresent) return;
    this.stats.sent++;
    this.#link.send(bytes, this.usbPort);
    this.emit('tx', bytes, this.usbPort);
  }

  #sendDin(bytes: Uint8Array): void {
    if (this.din === undefined || !this.#powered || this.#booting) return;
    this.stats.sent++;
    this.#link.send(bytes, this.din);
    this.emit('tx', bytes, this.din);
  }

  /** The tempo beat and the tuner on the 5-pin Out, while powered. */
  #startLoops(): void {
    const gen = ++this.#loopGen;
    const beat = () => {
      if (gen !== this.#loopGen) return;
      const s = this.state;
      if (s.settings.sendRealtimeSysex) {
        this.#sendDin(encodeMessage({ kind: 'tempoBeat' }, s.model));
      }
      this.#after(60000 / s.loaded.tempo, beat);
    };
    const tuner = () => {
      if (gen !== this.#loopGen) return;
      const s = this.state;
      const now = this.#clock.now();
      if (!s.tuner) this.#tunerOnAt = undefined;
      else {
        this.#tunerOnAt ??= now;
        const reading = tunerReading(this.tunerSignal, now - this.#tunerOnAt);
        if (reading && s.settings.sendRealtimeSysex) {
          this.#sendDin(encodeMessage({ kind: 'tuner', ...reading }, s.model));
        }
      }
      this.#after(this.#tunerIntervalMs, tuner);
    };
    this.#after(60000 / this.state.loaded.tempo, beat);
    this.#after(this.#tunerIntervalMs, tuner);
  }

  /** The editor connects: its hello, then its stream until it quits or the link goes. */
  #startEditor(): void {
    const gen = ++this.#editorGen;
    const send = (bytes: Uint8Array) => {
      if (gen === this.#editorGen) this.#sendUsb(bytes);
    };
    send(EDITOR_HELLO);
    this.#after(EDITOR_HELLO_GAP_MS, () => {
      send(encodeMessage({ kind: 'firmware', ...this.state.firmware }, this.state.model));
    });
    this.#after(2 * EDITOR_HELLO_GAP_MS, () => {
      send(EDITOR_47);
    });
    let i = 0;
    const next = () => {
      if (gen !== this.#editorGen) return;
      const bytes = EDITOR_STREAM[i++ % EDITOR_STREAM.length];
      if (bytes) send(bytes);
      this.#after(EDITOR_INTERVAL_MS, next);
    };
    this.#after(3 * EDITOR_HELLO_GAP_MS, next);
  }
}
