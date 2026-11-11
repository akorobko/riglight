// A virtual MIDI cable: the host end is a MidiTransport, the device end is what a fake unit (the
// simulator from M2, or a test) plugs into. Unlike the fake transport, messages travel through
// an injected clock with a latency, so replies never arrive inside send() — as on real hardware,
// where the unit answers in 1 to 3 ms (docs/protocol/axe-fx-sysex.md, section 1).

import { systemClock, type Clock } from './clock.ts';
import type {
  MidiInputMessage,
  MidiOpenOptions,
  MidiPorts,
  MidiTransport,
  Unsubscribe,
} from './transport.ts';

export interface LoopbackOptions {
  /** The ports the host sees (default: one "Axe-Fx III" input and output). */
  readonly ports?: MidiPorts;
  readonly clock?: Clock;
  /** Delay in each direction (default 1 ms). */
  readonly latencyMs?: number;
}

/** The device's end of the cable. */
export interface LoopbackDevice {
  /** Sends a message to the host, on the given input port (default: the first one opened). */
  send(bytes: Uint8Array, port?: string): void;
  /** Called with every message the host sends. */
  onMessage(listener: (bytes: Uint8Array) => void): Unsubscribe;
}

export interface LoopbackHost extends MidiTransport {
  /** The ports listPorts() reports; change it to plug or unplug the device. */
  ports: MidiPorts;
}

export interface Loopback {
  readonly host: LoopbackHost;
  readonly device: LoopbackDevice;
}

export const LOOPBACK_PORT = 'Axe-Fx III';

export function createLoopback(options: LoopbackOptions = {}): Loopback {
  const clock = options.clock ?? systemClock;
  const latency = options.latencyMs ?? 1;
  const hostListeners = new Set<(message: MidiInputMessage) => void>();
  const deviceListeners = new Set<(bytes: Uint8Array) => void>();
  let opened: MidiOpenOptions | undefined;
  /** Bumped on every open and close, so messages in flight on an old connection are dropped. */
  let session = 0;

  const host: LoopbackHost = {
    ports: options.ports ?? { inputs: [LOOPBACK_PORT], outputs: [LOOPBACK_PORT] },
    listPorts() {
      return { inputs: [...host.ports.inputs], outputs: [...host.ports.outputs] };
    },
    open(o) {
      if (!host.ports.outputs.includes(o.output)) {
        throw new Error(`no output port named "${o.output}"`);
      }
      for (const name of o.inputs) {
        if (!host.ports.inputs.includes(name)) throw new Error(`no input port named "${name}"`);
      }
      session++;
      opened = o;
    },
    get isOpen() {
      return opened !== undefined;
    },
    send(bytes) {
      if (!opened) throw new Error('MIDI output is not open');
      const copy = bytes.slice();
      const at = session;
      clock.setTimeout(() => {
        if (at !== session) return;
        for (const listener of deviceListeners) listener(copy);
      }, latency);
    },
    onMessage(listener): Unsubscribe {
      hostListeners.add(listener);
      return () => hostListeners.delete(listener);
    },
    close() {
      session++;
      opened = undefined;
    },
  };

  const device: LoopbackDevice = {
    send(bytes, port) {
      const name = port ?? opened?.inputs[0];
      if (!opened || name === undefined || !opened.inputs.includes(name)) return;
      const copy = bytes.slice();
      const at = session;
      clock.setTimeout(() => {
        if (at !== session) return;
        for (const listener of hostListeners) listener({ bytes: copy, port: name });
      }, latency);
    },
    onMessage(listener): Unsubscribe {
      deviceListeners.add(listener);
      return () => deviceListeners.delete(listener);
    },
  };

  return { host, device };
}
