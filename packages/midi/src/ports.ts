// Finding the unit among the MIDI ports. Port names differ by OS and driver and are confirmed by
// captures (docs/protocol/axe-fx-sysex.md, section 1); until then the match is by the model
// name anywhere in the port name.

import type { MidiPorts } from './transport.ts';

/** Model names as they may appear in port names. */
const UNIT_PATTERN = /axe[\s-]?fx\s*(iii|3)\b|\bfm\s?3\b|\bfm\s?9\b/i;

/** True when a port name looks like a Fractal unit's USB port. */
export const isUnitPort = (name: string): boolean => UNIT_PATTERN.test(name);

/** The unit's USB input and output, when the ports list has them. */
export function findUnitPorts(ports: MidiPorts): { input?: string; output?: string } {
  const input = ports.inputs.find(isUnitPort);
  const output = ports.outputs.find(isUnitPort);
  return {
    ...(input !== undefined && { input }),
    ...(output !== undefined && { output }),
  };
}
