import { describe, expect, it } from 'vitest';
import {
  controlChange,
  createFakeTransport,
  createMidiOutputs,
  hex,
  programChange,
  type FakeTransport,
} from '../src/index.ts';

describe('channel messages', () => {
  it('build a program change and a control change on a channel', () => {
    expect(hex(programChange(5))).toBe('C0 05');
    expect(hex(programChange(127, 15))).toBe('CF 7F');
    expect(hex(controlChange(64, 127, 1))).toBe('B1 40 7F');
  });

  it('refuse values MIDI does not have', () => {
    expect(() => programChange(128)).toThrow(RangeError);
    expect(() => controlChange(1, -1)).toThrow(RangeError);
    expect(() => programChange(0, 16)).toThrow(RangeError);
  });
});

describe('createMidiOutputs', () => {
  const setup = () => {
    const made: FakeTransport[] = [];
    const outputs = createMidiOutputs(() => {
      const t = createFakeTransport({ inputs: [], outputs: ['A', 'B'] });
      made.push(t);
      return t;
    });
    return { made, outputs };
  };

  it('opens each port once, with no inputs, and keeps it open', () => {
    const { made, outputs } = setup();
    outputs.send('A', programChange(1));
    outputs.send('A', programChange(2));
    outputs.send('B', programChange(3));
    expect(made.map((t) => t.opened)).toEqual([
      { output: 'A', inputs: [] },
      { output: 'B', inputs: [] },
    ]);
    expect(made[0]?.sent.map(hex)).toEqual(['C0 01', 'C0 02']);
    outputs.close();
    expect(made.every((t) => !t.isOpen)).toBe(true);
  });

  it('throws for a missing port, and opens a port again after a failed send', () => {
    const { made, outputs } = setup();
    expect(() => {
      outputs.send('C', programChange(1));
    }).toThrow();
    outputs.send('A', programChange(1));
    const first = made.at(-1);
    if (!first) throw new Error('not opened');
    first.send = () => {
      throw new Error('unplugged');
    };
    expect(() => {
      outputs.send('A', programChange(2));
    }).toThrow('unplugged');
    expect(first.isOpen).toBe(false);
    outputs.send('A', programChange(3));
    expect(made.at(-1)?.sent.map(hex)).toEqual(['C0 03']);
  });
});
