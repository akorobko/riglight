import { describe, expect, it } from 'vitest';
import { findUnitPorts, isUnitPort } from '../src/index.ts';

describe('isUnitPort', () => {
  it.each(['Axe-Fx III', 'AXE-FX III MIDI In', 'Axe-Fx III Port 1', 'FM3', 'FM9 MIDI Out'])(
    'matches %s',
    (name) => {
      expect(isUnitPort(name)).toBe(true);
    },
  );

  it.each(['IAC Driver Bus 1', 'Axe-Fx II', 'UM-ONE', 'FM30 Synth'])('skips %s', (name) => {
    expect(isUnitPort(name)).toBe(false);
  });
});

describe('findUnitPorts', () => {
  it('finds the USB input and output', () => {
    expect(
      findUnitPorts({ inputs: ['UM-ONE', 'Axe-Fx III'], outputs: ['Axe-Fx III', 'UM-ONE'] }),
    ).toEqual({ input: 'Axe-Fx III', output: 'Axe-Fx III' });
    expect(findUnitPorts({ inputs: [], outputs: [] })).toEqual({});
  });
});
