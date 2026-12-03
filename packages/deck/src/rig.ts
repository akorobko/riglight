// The deck's view of the unit: the store to read and the commands to send. RigConnection is the
// real one, an AxeFxConnection over a MidiTransport (native MIDI in the plugin, the dev bridge
// against the simulator, a loopback in tests) that follows the connection settings.

import { EventEmitter } from 'node:events';
import { AxeFxConnection, type Traffic, type UpdatesMode } from '@riglight/axefx';
import {
  createMidiOutputs,
  systemClock,
  type Clock,
  type MidiOutputs,
  type LooperButton,
  type MidiPorts,
  type MidiTransport,
} from '@riglight/midi';
import { AXE_FX_III, RigStore, type DeviceProfile, type Target, type Value } from '@riglight/model';
import { SILENT, type Logger } from './log.ts';
import type { ConnectionSettings } from './settings.ts';

/** What the key controllers need from the unit. */
export interface RigControl {
  readonly store: RigStore;
  /** The connected unit's profile (the Axe-Fx III's while none is connected). */
  readonly profile: DeviceProfile;
  /** How changes arrive now; undefined while not connected. */
  readonly mode: UpdatesMode | undefined;
  /** A 5-pin MIDI input is open: tuner readings and the beat can arrive. */
  readonly push: boolean;
  /** Why there is no connection, when the ports are not open (e.g. "No Axe-Fx port"). */
  readonly problem: string | undefined;
  /** The tuner as last switched from here; undefined: not known. */
  readonly tunerOn: boolean | undefined;
  /** Called on every store change and when the ports, the mode or the tuner change. */
  subscribe(listener: () => void): () => void;
  // Commands: false when nothing was sent (not live, or out of range).
  selectPreset(preset: number): boolean;
  setScene(scene: number): boolean;
  toggleBypass(block: number): boolean;
  setChannel(block: number, channel: number): boolean;
  tapTempo(): boolean;
  setTuner(on: boolean): boolean;
  looperPress(button: LooperButton): boolean;
  /** Reads everything again. */
  resync(): void;
  /** Asks for a stored preset's name, behind everything else (a key shows it). */
  readPresetName(preset: number): void;
  /** The MIDI output ports the system has (a MIDI message key's choices). */
  outputPorts(): readonly string[];
  /**
   * Sends a channel message (a MIDI message key) to an output port, the unit's own when
   * `port` is undefined; false when it could not go out (no such port, or the unit's is shut).
   */
  sendMidi(port: string | undefined, bytes: Uint8Array): boolean;
}

export interface RigConnectionOptions {
  readonly transport: MidiTransport;
  readonly clock?: Clock;
  readonly log?: Logger;
  /** A 5-pin input to use while the settings name none (the dev bridge's simulated interface). */
  readonly defaultPushInput?: string | undefined;
  /**
   * A new transport for another output port (MIDI message keys); absent: only the unit's port
   * can be sent to.
   */
  readonly outputs?: (() => MidiTransport) | undefined;
  /** Options for every AxeFxConnection (tests shorten the timings). */
  readonly connect?: ConstructorParameters<typeof AxeFxConnection>[1];
}

/** What RigConnection reports for diagnostics (the Control Center's MIDI log and checks). */
export interface RigEvents {
  /** New connection settings: a new connection starts (the counters of the old one end). */
  configure: [settings: ConnectionSettings, pushInput: string | undefined];
  /** Ports opened or closed. */
  ports: [open: { readonly output: string; readonly inputs: readonly string[] } | undefined];
  /** Every MIDI message in and out. */
  traffic: [traffic: Traffic];
  /** A write the unit did not confirm. */
  commandFailed: [target: Target, value: Value, reason: string];
}

/** How long the list of output ports is kept before the system is asked again. */
const PORTS_TTL_MS = 1000;

/** Commands throw RangeError for values the unit doesn't have; the keys get false instead. */
function attempt(fn: () => boolean): boolean {
  try {
    return fn();
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

const sameSettings = (a: ConnectionSettings, b: ConnectionSettings): boolean =>
  a.output === b.output &&
  a.input === b.input &&
  a.pushInput === b.pushInput &&
  a.midiChannel === b.midiChannel &&
  a.updates === b.updates;

/**
 * The plugin's one connection to the unit. The store outlives the connection: when the
 * connection settings change, the old connection stops, the store is cleared (it may be
 * another unit now) and a new connection fills it.
 */
export class RigConnection extends EventEmitter<RigEvents> implements RigControl {
  readonly store = new RigStore();
  private readonly transport: MidiTransport;
  private readonly clock: Clock;
  private readonly log: Logger;
  private readonly defaultPushInput: string | undefined;
  private readonly connectOptions: RigConnectionOptions['connect'];
  private connection: AxeFxConnection | undefined;
  private settings: ConnectionSettings | undefined;
  private readonly changeListeners = new Set<() => void>();
  private tuner: boolean | undefined;
  private scanProblem: string | undefined = 'Looking for the unit';
  private readonly outputs: MidiOutputs | undefined;
  private portCache: { readonly at: number; readonly outputs: readonly string[] } | undefined;

  constructor(options: RigConnectionOptions) {
    super();
    this.transport = options.transport;
    this.clock = options.clock ?? systemClock;
    this.log = options.log ?? SILENT;
    this.defaultPushInput = options.defaultPushInput;
    this.connectOptions = options.connect;
    this.outputs = options.outputs && createMidiOutputs(options.outputs);
    this.store.subscribe(() => {
      this.notify();
    });
  }

  get profile(): DeviceProfile {
    return this.connection?.client?.profile ?? AXE_FX_III;
  }

  get mode(): UpdatesMode | undefined {
    return this.connection?.client?.mode;
  }

  get push(): boolean {
    const push = this.pushInput();
    return push !== undefined && this.connection?.ports?.inputs.includes(push) === true;
  }

  get problem(): string | undefined {
    return this.connection?.ports ? undefined : this.scanProblem;
  }

  get tunerOn(): boolean | undefined {
    return this.tuner;
  }

  /** The connection settings in use; undefined before configure(). */
  get connectionSettings(): ConnectionSettings | undefined {
    return this.settings;
  }

  /** The 5-pin input in use: the settings' one, or the dev bridge's simulated interface. */
  get pushInputName(): string | undefined {
    return this.pushInput();
  }

  /** The ports in use, while open. */
  get openPorts(): { readonly output: string; readonly inputs: readonly string[] } | undefined {
    return this.connection?.ports;
  }

  /** The MIDI ports the system has now (empty when listing them failed). */
  listPorts(): MidiPorts {
    try {
      return this.transport.listPorts();
    } catch (error) {
      this.log.warn('MIDI: listing ports failed:', error);
      return { inputs: [], outputs: [] };
    }
  }

  subscribe(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  /** Connects with these settings, or does nothing if they did not change. */
  configure(settings: ConnectionSettings): void {
    if (this.settings && sameSettings(this.settings, settings)) return;
    const previous = this.connection;
    this.settings = settings;
    if (previous) {
      previous.stop();
      previous.removeAllListeners();
      this.store.clear();
    }
    const pushInput = this.pushInput();
    this.log.info(
      `connecting: output ${settings.output ?? '(found by name)'}, input ${settings.input ?? '(found by name)'}, 5-pin ${pushInput ?? 'none'}, updates ${settings.updates}`,
    );
    const conn = new AxeFxConnection(this.transport, {
      ...this.connectOptions,
      clock: this.clock,
      store: this.store,
      ...(settings.output !== undefined && { output: settings.output }),
      ...(settings.input !== undefined && { input: settings.input }),
      pushInput,
      updates: settings.updates,
      midiChannel: settings.midiChannel - 1,
    });
    this.emit('configure', settings, pushInput);
    conn.on('open', (output, inputs) => {
      this.log.info(`ports open: ${output} -> ${inputs.join(', ')}`);
      this.scanProblem = undefined;
      this.emit('ports', { output, inputs });
      this.notify();
    });
    conn.on('close', () => {
      this.log.info('ports closed');
      this.emit('ports', undefined);
      this.scanProblem = 'No Axe-Fx port';
      this.tuner = undefined;
      this.notify();
    });
    conn.on('error', (error) => {
      this.log.warn('MIDI:', error);
    });
    conn.on('state', (state, from) => {
      this.log.info(`link: ${from} -> ${state}`);
    });
    conn.on('mode', (mode) => {
      this.log.info(`updates: ${mode}`);
      this.notify();
    });
    conn.on('commandFailed', (target, value, reason) => {
      this.log.warn(`write failed (${reason}):`, target, value);
      this.emit('commandFailed', target, value, reason);
    });
    conn.on('traffic', (traffic) => {
      this.emit('traffic', traffic);
    });
    this.connection = conn;
    conn.start();
    // The first scan ran in start(): no port means no unit yet.
    if (!conn.ports) this.scanProblem = 'No Axe-Fx port';
    this.notify();
  }

  stop(): void {
    this.outputs?.close();
    this.connection?.stop();
    this.connection?.removeAllListeners();
    this.connection = undefined;
    this.settings = undefined;
  }

  selectPreset(preset: number): boolean {
    return attempt(() => this.connection?.client?.selectPreset(preset) ?? false);
  }

  setScene(scene: number): boolean {
    return attempt(() => this.connection?.client?.setScene(scene) ?? false);
  }

  toggleBypass(block: number): boolean {
    return attempt(() => this.connection?.client?.toggleBypass(block) ?? false);
  }

  setChannel(block: number, channel: number): boolean {
    return attempt(() => this.connection?.client?.setChannel(block, channel) ?? false);
  }

  tapTempo(): boolean {
    return this.connection?.client?.tapTempo() ?? false;
  }

  setTuner(on: boolean): boolean {
    const sent = this.connection?.client?.setTuner(on) ?? false;
    if (sent) {
      this.tuner = on;
      this.notify();
    }
    return sent;
  }

  looperPress(button: LooperButton): boolean {
    return this.connection?.client?.looperPress(button) ?? false;
  }

  resync(): void {
    this.connection?.client?.resync();
  }

  readPresetName(preset: number): void {
    this.connection?.client?.readPresetName(preset);
  }

  outputPorts(): readonly string[] {
    // Keys ask on every frame; the system's list is read at most once a second.
    const now = this.clock.now();
    if (!this.portCache || now - this.portCache.at >= PORTS_TTL_MS) {
      this.portCache = { at: now, outputs: this.listPorts().outputs };
    }
    return this.portCache.outputs;
  }

  sendMidi(port: string | undefined, bytes: Uint8Array): boolean {
    const unit = this.connection?.ports?.output;
    try {
      if (port === undefined || port === unit) {
        if (unit === undefined || !this.transport.isOpen) return false;
        this.transport.send(bytes);
        return true;
      }
      if (!this.outputs) return false;
      this.outputs.send(port, bytes);
      return true;
    } catch (error) {
      this.log.warn(`MIDI: sending to ${port ?? unit ?? 'the unit'} failed:`, error);
      this.portCache = undefined;
      return false;
    }
  }

  private pushInput(): string | undefined {
    return this.settings?.pushInput ?? this.defaultPushInput;
  }

  private notify(): void {
    for (const listener of [...this.changeListeners]) listener();
  }
}
