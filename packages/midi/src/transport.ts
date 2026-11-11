// The seam between the pure core and MIDI hardware (docs/design/02-architecture.md). The codec,
// adaptor, simulator and tools talk to a MidiTransport; only packages/midi-native implements it
// over the native addon. Tests use in-process fakes and never open real ports.

/** Port names the operating system reports right now. */
export interface MidiPorts {
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
}

/**
 * What to open: one output for requests, and one or more inputs. With USB alone the input is
 * the unit's USB port; with a 5-pin cable a second input (a MIDI interface) carries the push
 * data (tuner, tempo beat) that the unit sends only on its MIDI Out jack.
 */
export interface MidiOpenOptions {
  readonly output: string;
  readonly inputs: readonly string[];
}

/** One message from an input port. SysEx arrives complete, F0 to F7. */
export interface MidiInputMessage {
  readonly bytes: Uint8Array;
  /** The input port's name. */
  readonly port: string;
}

export type Unsubscribe = () => void;

export interface MidiTransport {
  /** The ports available now (a fresh list on every call). */
  listPorts(): MidiPorts;
  /** Opens the ports; throws when a named port is missing. Closes anything already open. */
  open(options: MidiOpenOptions): void;
  /** True while ports are open. */
  readonly isOpen: boolean;
  /** Sends one complete message to the output port. */
  send(bytes: Uint8Array): void;
  onMessage(listener: (message: MidiInputMessage) => void): Unsubscribe;
  /** Closes every open port; safe to call when nothing is open. */
  close(): void;
}
