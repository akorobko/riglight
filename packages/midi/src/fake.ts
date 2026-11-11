// An in-process MidiTransport for tests and tools: no hardware, no native code. It records what
// is sent and lets the test play the device's side, by answering each send or by pushing
// messages on its own. The simulator (packages/simulator) is the full fake unit, on the loopback.

import type {
  MidiInputMessage,
  MidiOpenOptions,
  MidiPorts,
  MidiTransport,
  Unsubscribe,
} from './transport.ts';

export interface FakeTransport extends MidiTransport {
  /** The ports listPorts() reports; change it to plug or unplug a device. */
  ports: MidiPorts;
  /** Everything sent, in order. */
  readonly sent: Uint8Array[];
  /** What open() was last called with, while open. */
  readonly opened: MidiOpenOptions | undefined;
  /** Delivers a message as if it arrived on an input (the first open input by default). */
  receive(bytes: Uint8Array, port?: string): void;
  /** Called on every send; return messages to deliver back at once. */
  respond: ((bytes: Uint8Array) => readonly Uint8Array[]) | undefined;
  /** Make listPorts() throw, as when the native addon fails to load. */
  failure: Error | undefined;
}

export function createFakeTransport(ports: MidiPorts = { inputs: [], outputs: [] }): FakeTransport {
  const listeners = new Set<(message: MidiInputMessage) => void>();
  let opened: MidiOpenOptions | undefined;

  const fake: FakeTransport = {
    ports,
    sent: [],
    respond: undefined,
    failure: undefined,
    get opened() {
      return opened;
    },
    get isOpen() {
      return opened !== undefined;
    },
    listPorts() {
      if (fake.failure) throw fake.failure;
      return { inputs: [...fake.ports.inputs], outputs: [...fake.ports.outputs] };
    },
    open(options) {
      if (!fake.ports.outputs.includes(options.output)) {
        throw new Error(`no output port named "${options.output}"`);
      }
      for (const name of options.inputs) {
        if (!fake.ports.inputs.includes(name)) throw new Error(`no input port named "${name}"`);
      }
      opened = options;
    },
    send(bytes) {
      if (!opened) throw new Error('MIDI output is not open');
      fake.sent.push(bytes);
      for (const reply of fake.respond?.(bytes) ?? []) fake.receive(reply);
    },
    receive(bytes, port) {
      const name = port ?? opened?.inputs[0];
      if (name === undefined) return;
      for (const listener of listeners) listener({ bytes, port: name });
    },
    onMessage(listener): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      opened = undefined;
    },
  };
  return fake;
}
