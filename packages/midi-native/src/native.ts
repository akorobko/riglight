// MidiTransport over @julusian/midi (docs/design/02-architecture.md, "MIDI access"). The addon
// ships prebuilt Node-API binaries for macOS and Windows inside its npm package, so it loads in
// the Stream Deck app's Node without a rebuild, and the plugin build copies those binaries into
// the plugin folder.
//
// Ports are opened by name, because indexes change when devices come and go. SysEx is ignored
// by default in RtMidi and is switched on here; timing clock and active sensing stay ignored.
//
// The addon is imported on first use (loadNativeTransport), not when this module loads: a
// plugin built for the simulator carries no binary for the computer running the tests, and
// must start without one.

import type midiModule from '@julusian/midi';
import { splitMessages } from '@riglight/midi';
import type {
  MidiInputMessage,
  MidiOpenOptions,
  MidiPorts,
  MidiTransport,
  Unsubscribe,
} from '@riglight/midi';

/** RtMidi's SysEx buffer: big enough for a status dump, in a few chunks on Windows. */
const SYSEX_BUFFER_SIZE = 4096;
const SYSEX_BUFFER_COUNT = 4;

function portNames(port: { getPortCount(): number; getPortName(i: number): string }): string[] {
  const names: string[] = [];
  for (let i = 0; i < port.getPortCount(); i++) names.push(port.getPortName(i));
  return names;
}

type Midi = typeof midiModule;

/** Loads the addon and makes a transport on it. */
export async function loadNativeTransport(): Promise<MidiTransport> {
  const midi = (await import('@julusian/midi')).default;
  return createNativeTransport(midi);
}

/** Loads the addon and returns a maker of transports on it: one for each port opened. */
export async function loadNativeTransports(): Promise<() => MidiTransport> {
  const midi = (await import('@julusian/midi')).default;
  return () => createNativeTransport(midi);
}

/** A transport on an addon that is already loaded. */
export function createNativeTransport(midi: Midi): MidiTransport {
  const listeners = new Set<(message: MidiInputMessage) => void>();
  let output: InstanceType<typeof midi.Output> | undefined;
  let inputs: InstanceType<typeof midi.Input>[] = [];

  const close = () => {
    for (const input of inputs) {
      input.removeAllListeners();
      input.closePort();
      input.destroy();
    }
    inputs = [];
    output?.closePort();
    output?.destroy();
    output = undefined;
  };

  const listPorts = (): MidiPorts => {
    const input = new midi.Input();
    const out = new midi.Output();
    try {
      return { inputs: portNames(input), outputs: portNames(out) };
    } finally {
      input.destroy();
      out.destroy();
    }
  };

  return {
    listPorts,
    open(options: MidiOpenOptions) {
      close();
      try {
        const out = new midi.Output();
        output = out;
        out.openPortByName(options.output);
        for (const name of options.inputs) {
          const input = new midi.Input();
          inputs.push(input);
          input.setBufferSize(SYSEX_BUFFER_SIZE, SYSEX_BUFFER_COUNT);
          input.ignoreTypes(false, true, true);
          input.on('messageBuffer', (_delta: number, bytes: Buffer) => {
            const message = { bytes: new Uint8Array(bytes), port: name };
            for (const listener of listeners) listener(message);
          });
          input.openPortByName(name);
        }
      } catch (error) {
        close();
        throw error;
      }
    },
    get isOpen() {
      return output !== undefined;
    },
    send(bytes: Uint8Array) {
      if (!output) throw new Error('MIDI output is not open');
      // One message per call: the library drops a longer non-SysEx buffer (splitMessages).
      for (const message of splitMessages(bytes)) output.sendMessage(Buffer.from(message));
    },
    onMessage(listener): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close,
  };
}
