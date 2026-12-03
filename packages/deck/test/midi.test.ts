// MIDI message keys (issue #28): a program or control change to other gear on any output, or
// to the unit's own port.

import { createFakeTransport, hex, type FakeTransport } from '@riglight/midi';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  inspectorView,
  midiFields,
  readSpec,
  shortPort,
  specFromAction,
} from '../src/index.ts';
import { harness } from './harness.ts';

const GEAR = 'Switcher MIDI Port 1';

/** A harness with one more output, GEAR; `sent` has what went out on it, in hex. */
function withGear() {
  const opened: FakeTransport[] = [];
  const h = harness({
    outputs: () => {
      const t = createFakeTransport({ inputs: [], outputs: [GEAR] });
      opened.push(t);
      return t;
    },
  });
  h.loop.host.ports = {
    inputs: h.loop.host.ports.inputs,
    outputs: [...h.loop.host.ports.outputs, GEAR],
  };
  const sent = () => opened.flatMap((t) => t.sent.map((b) => hex(b)));
  return { ...h, opened, sent };
}

describe('MIDI message specs', () => {
  it('fall back to program change 0 on channel 1, to the unit', () => {
    expect(specFromAction('midi', {})).toEqual({
      type: 'midi',
      channel: 1,
      message: 'pc',
      number: 0,
      value: 127,
      off: 0,
    });
  });

  it('read a toggle with its port, values, name and colour', () => {
    const v = {
      type: 'midi',
      port: ' Switcher ',
      channel: 16,
      message: 'toggle',
      number: '64',
      value: 100,
      off: 5,
      label: 'Wah',
      color: '#FF0000',
    };
    expect(readSpec(v)).toEqual({
      type: 'midi',
      port: 'Switcher',
      channel: 16,
      message: 'toggle',
      number: 64,
      value: 100,
      off: 5,
      label: 'Wah',
      color: '#ff0000',
    });
    expect(specFromAction('midi', { ...v, channel: 17, number: 128, message: 'x' })).toMatchObject({
      channel: 1,
      number: 0,
      message: 'pc',
    });
  });

  it('shorten port names for the key', () => {
    expect(shortPort('MIDISPORT 2x2 Anniversary Port 1')).toBe('MIDISPORT 2X2 ANNIVERSARY 1');
    expect(shortPort('USB MIDI Interface (2)')).toBe('USB MIDI INTERFACE');
  });
});

describe('MIDI message keys', () => {
  it('send a program change to another port and flash', () => {
    const h = withGear();
    h.place('k', 'midi', { port: GEAR, channel: 2, number: 5 });
    h.run(200);
    expect(h.shown('k')).toMatchObject({
      kind: 'midi',
      message: 'PC 5',
      target: 'SWITCHER MIDI 1 · CH 2',
      noPort: false,
      sent: false,
    });
    h.deck.down('k');
    h.run(100);
    expect(h.sent()).toEqual(['C1 05']);
    expect(h.shown('k')).toMatchObject({ sent: true });
    h.deck.up('k');
    h.run(600);
    expect(h.shown('k')).toMatchObject({ sent: false });
    expect(h.alerts).toEqual([]);
  });

  it('send a control change with its value', () => {
    const h = withGear();
    h.place('k', 'midi', { port: GEAR, message: 'cc', number: 11, value: 90 });
    h.tap('k');
    expect(h.sent()).toEqual(['B0 0B 5A']);
  });

  it('toggle between two values, shared by keys for the same control change', () => {
    const h = withGear();
    const settings = { port: GEAR, message: 'toggle', number: 64, value: 127, off: 0 };
    h.place('a', 'midi', settings);
    h.place('b', 'midi', { ...settings, label: 'Tails' });
    h.run(200);
    expect(h.shown('a')).toMatchObject({ on: false });
    h.tap('a');
    expect(h.shown('a')).toMatchObject({ on: true });
    expect(h.shown('b')).toMatchObject({ on: true, name: 'Tails' });
    h.tap('b');
    expect(h.sent()).toEqual(['B0 40 7F', 'B0 40 00']);
    expect(h.shown('a')).toMatchObject({ on: false });
  });

  it('show a port that is not there, and alert on a tap', () => {
    const h = withGear();
    h.place('k', 'midi', { port: 'Gone' });
    h.run(200);
    expect(h.shown('k')).toMatchObject({ noPort: true, target: 'GONE · CH 1' });
    h.tap('k');
    expect(h.alerts).toEqual(['k']);
    expect(h.sent()).toEqual([]);
  });

  it('send to the unit without a port, once it is connected', () => {
    const h = harness();
    h.place('k', 'midi', { number: 3 });
    h.run(200);
    expect(h.shown('k')).toMatchObject({ target: 'AXE-FX III · CH 1' });
    h.live();
    const got: string[] = [];
    h.loop.device.onMessage((bytes) => got.push(hex(bytes)));
    h.tap('k');
    expect(h.alerts).toEqual([]);
    expect(got).toContain('C0 03');
  });

  it('offer the outputs and the fields of the message in the inspector', () => {
    const h = withGear();
    const spec = specFromAction('midi', { port: 'Gone', message: 'toggle' });
    if (spec.type !== 'midi') throw new Error('not a MIDI key');
    const fields = midiFields(h.rig, spec);
    expect(fields.map((f) => f.key)).toEqual([
      'port',
      'channel',
      'message',
      'number',
      'value',
      'off',
    ]);
    expect(fields[0]?.options.map((o) => o.label)).toEqual([
      'The Axe-Fx III (its own port)',
      ...h.loop.host.ports.outputs,
      'Gone (not connected)',
    ]);
    const view = inspectorView({
      kind: 'midi',
      settings: { port: GEAR, message: 'cc', number: 7, value: 100 },
      rig: h.rig,
      global: DEFAULT_SETTINGS,
    });
    expect(view.summary).toBe(`Sends control change 7, value 100, to ${GEAR} on channel 1.`);
    expect(view.fields.map((f) => f.key)).toEqual([
      'port',
      'channel',
      'message',
      'number',
      'value',
      'label',
      'color',
    ]);
  });
});
