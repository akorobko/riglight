// Output ports for other gear: the MIDI message key sends a program or control change to any
// output the system has (a switcher, an amp, a second unit), not only the unit's port. Each
// port gets its own transport, opened on first use and kept open; a send that fails closes it,
// so the next send opens it again (the device was unplugged and plugged in).

import type { MidiTransport } from './transport.ts';

export interface MidiOutputs {
  /** Sends one message to an output port; throws when the port is missing or the send fails. */
  send(port: string, bytes: Uint8Array): void;
  /** Closes every port opened here. */
  close(): void;
}

/** Outputs over transports from `make` (the native addon in the plugin, fakes in tests). */
export function createMidiOutputs(make: () => MidiTransport): MidiOutputs {
  const open = new Map<string, MidiTransport>();
  return {
    send(port, bytes) {
      let transport = open.get(port);
      if (!transport) {
        transport = make();
        transport.open({ output: port, inputs: [] });
        open.set(port, transport);
      }
      try {
        transport.send(bytes);
      } catch (error) {
        transport.close();
        open.delete(port);
        throw error;
      }
    },
    close() {
      for (const transport of open.values()) transport.close();
      open.clear();
    },
  };
}
