// Wires an AxeFxClient to a MidiTransport and keeps it connected: the usual way to talk to the
// unit. The ports are found by name (the unit's USB port unless named), checked every second,
// and opened again when they come back (the unit switched off and on, or the cable replugged).
// Each open starts the client with its quiet period, so a unit that is still booting is not
// flooded.

import { EventEmitter } from 'node:events';
import {
  findUnitPorts,
  modelFromPortName,
  systemClock,
  type Clock,
  type MidiPorts,
  type MidiTransport,
} from '@riglight/midi';
import { RigStore } from '@riglight/model';
import { AxeFxClient, type ClientEvents, type ClientOptions } from './client.ts';

export interface ConnectOptions extends Partial<Omit<ClientOptions, 'model'>> {
  /** Output port name; default: the unit's USB port, found by name. */
  readonly output?: string;
  /** Input port name for replies; default: the unit's USB port. */
  readonly input?: string;
  /** How often to look for the ports (default 1000 ms). */
  readonly scanMs?: number;
  /** Store to fill (default: a new one). */
  readonly store?: RigStore;
  readonly clock?: Clock;
}

/** The client's events, forwarded across reconnects, plus the connection's own. */
export interface ConnectionEvents extends ClientEvents {
  /** The ports were opened. */
  open: [output: string, inputs: readonly string[]];
  /** The ports were closed: the unit went away, or stop(). */
  close: [];
  /** Opening the ports or listing them failed; retried on the next scan. */
  error: [error: unknown];
}

/** Keeps a client connected to the unit until stop(). */
export class AxeFxConnection extends EventEmitter<ConnectionEvents> {
  readonly store: RigStore;
  readonly transport: MidiTransport;
  readonly options: ConnectOptions;
  #client: AxeFxClient | undefined;
  readonly #clock: Clock;
  #timer: unknown;
  #unsubscribe: (() => void) | undefined;
  #open: { output: string; inputs: readonly string[] } | undefined;
  #stopped = false;

  constructor(transport: MidiTransport, options: ConnectOptions = {}) {
    super();
    this.transport = transport;
    this.options = options;
    this.store = options.store ?? new RigStore();
    this.#clock = options.clock ?? systemClock;
  }

  /** The client for the open ports; undefined while the unit is not connected. */
  get client(): AxeFxClient | undefined {
    return this.#client;
  }

  /** The ports in use, while open. */
  get ports(): { output: string; inputs: readonly string[] } | undefined {
    return this.#open;
  }

  start(): void {
    this.#stopped = false;
    this.#scan();
  }

  stop(): void {
    this.#stopped = true;
    this.#clock.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#close();
  }

  #scan(): void {
    if (this.#stopped) return;
    try {
      this.#check(this.transport.listPorts());
    } catch (error) {
      this.emit('error', error);
    }
    this.#timer = this.#clock.setTimeout(() => {
      this.#scan();
    }, this.options.scanMs ?? 1000);
  }

  #check(ports: MidiPorts): void {
    const wanted = this.#wanted(ports);
    if (this.#open) {
      const present =
        ports.outputs.includes(this.#open.output) &&
        this.#open.inputs.every((name) => ports.inputs.includes(name));
      if (present) return;
      this.#close();
    }
    if (wanted) this.#openPorts(wanted.output, wanted.inputs);
  }

  #wanted(ports: MidiPorts): { output: string; inputs: string[] } | undefined {
    const unit = findUnitPorts(ports);
    const output = this.options.output ?? unit.output;
    const input = this.options.input ?? unit.input;
    if (output === undefined || input === undefined) return undefined;
    if (!ports.outputs.includes(output) || !ports.inputs.includes(input)) return undefined;
    const push = this.options.pushInput;
    const inputs =
      push !== undefined && push !== input && ports.inputs.includes(push) ? [input, push] : [input];
    return { output, inputs };
  }

  #openPorts(output: string, inputs: string[]): void {
    try {
      this.transport.open({ output, inputs });
    } catch (error) {
      this.emit('error', error);
      return;
    }
    this.#open = { output, inputs };
    const client = new AxeFxClient(
      {
        send: (bytes) => {
          try {
            this.transport.send(bytes);
            return true;
          } catch {
            return false;
          }
        },
      },
      this.store,
      {
        ...this.options,
        clock: this.#clock,
        model: modelFromPortName(output),
        pushInput: inputs.includes(this.options.pushInput ?? '')
          ? this.options.pushInput
          : undefined,
      },
    );
    this.#client = client;
    client.on('state', (...a) => this.emit('state', ...a));
    client.on('mode', (...a) => this.emit('mode', ...a));
    client.on('presetChanged', (...a) => this.emit('presetChanged', ...a));
    client.on('commandFailed', (...a) => this.emit('commandFailed', ...a));
    client.on('traffic', (...a) => this.emit('traffic', ...a));
    this.#unsubscribe = this.transport.onMessage((m) => {
      client.receive(m.bytes, m.port);
    });
    this.emit('open', output, inputs);
    client.start();
  }

  #close(): void {
    if (!this.#open) return;
    this.#client?.stop();
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#client = undefined;
    this.#open = undefined;
    try {
      this.transport.close();
    } catch (error) {
      this.emit('error', error);
    }
    this.emit('close');
  }
}

/** Starts a connection with the unit; it keeps the store in sync until stop(). */
export function connectAxeFx(
  transport: MidiTransport,
  options: ConnectOptions = {},
): AxeFxConnection {
  const connection = new AxeFxConnection(transport, options);
  connection.start();
  return connection;
}
