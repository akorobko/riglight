import { describe, expect, it } from 'vitest';
import { createLoopback, FakeClock } from '@riglight/midi';
import { T } from '@riglight/model';
import { AxeFxConnection } from '../src/index.ts';
import { TestUnit } from './unit.ts';

const UNIT = 'Axe-Fx III';

function setup() {
  const clock = new FakeClock();
  const loop = createLoopback({ clock, ports: { inputs: [], outputs: [] } });
  const unit = new TestUnit(loop);
  const connection = new AxeFxConnection(loop.host, { clock });
  const events: string[] = [];
  connection.on('open', (output) => events.push(`open ${output}`));
  connection.on('close', () => events.push('close'));
  connection.on('state', (s) => events.push(s));
  const plug = () => {
    loop.host.ports = { inputs: ['Other', UNIT], outputs: ['Other', UNIT] };
  };
  const unplug = () => {
    loop.host.ports = { inputs: ['Other'], outputs: ['Other'] };
  };
  return { clock, loop, unit, connection, events, plug, unplug };
}

describe('AxeFxConnection', () => {
  it('finds the unit’s port when it appears, waits out the quiet start and goes live', () => {
    const { clock, connection, events, plug } = setup();
    connection.start();
    clock.advance(5000);
    expect(events).toEqual([]);
    plug();
    clock.advance(1000);
    expect(events).toEqual([`open ${UNIT}`]);
    clock.advance(4000);
    expect(events).toEqual([`open ${UNIT}`, 'probing', 'syncing', 'live']);
    expect(connection.store.value(T.presetNumber)).toBe(1);
    expect(connection.client?.profile.model).toBe('Axe-Fx III');
  });

  it('closes when the port goes away and opens again when it comes back', () => {
    const { clock, connection, events, plug, unplug } = setup();
    plug();
    connection.start();
    clock.advance(5000);
    unplug();
    clock.advance(1000);
    expect(events.slice(-2)).toEqual(['idle', 'close']);
    expect(connection.client).toBeUndefined();
    expect(connection.store.connection).toBe('idle');
    plug();
    clock.advance(6000);
    expect(events.slice(-4)).toEqual([`open ${UNIT}`, 'probing', 'syncing', 'live']);
  });

  it('opens a 5-pin input next to USB when it is there', () => {
    const { clock, loop, connection } = setup();
    const c = new AxeFxConnection(loop.host, { clock, pushInput: 'MIDI Interface' });
    loop.host.ports = { inputs: [UNIT, 'MIDI Interface'], outputs: [UNIT] };
    c.start();
    clock.advance(10);
    expect(c.ports).toEqual({ output: UNIT, inputs: [UNIT, 'MIDI Interface'] });
    expect(c.client?.options.pushInput).toBe('MIDI Interface');
    c.stop();
    expect(connection.ports).toBeUndefined();
    expect(loop.host.isOpen).toBe(false);
  });

  it('picks the model from the port name and reports open errors', () => {
    const clock = new FakeClock();
    const loop = createLoopback({ clock, ports: { inputs: ['FM9'], outputs: ['FM9'] } });
    const c = new AxeFxConnection(loop.host, { clock });
    c.start();
    expect(c.client?.profile.model).toBe('FM9');
    c.stop();

    const errors: unknown[] = [];
    const broken = new AxeFxConnection(
      {
        ...loop.host,
        listPorts: () => {
          throw new Error('no MIDI');
        },
      },
      { clock },
    );
    broken.on('error', (e) => errors.push(e));
    broken.start();
    clock.advance(2000);
    expect(errors).toHaveLength(3);
    broken.stop();
  });
});
