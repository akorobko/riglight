import { describe, expect, it } from 'vitest';
import {
  encodeName,
  createFakeTransport,
  decodeMessage,
  encodeFrame,
  FakeClock,
  FN,
  MODEL,
  to14,
} from '@riglight/midi';
import { MidiSpike, spikeTitle, type Log } from '../src/spike.ts';

const UNIT = 'Axe-Fx III';
const silent: Log = { info: () => undefined, warn: () => undefined, error: () => undefined };
const name = encodeName;

/** A unit that answers the spike's queries. */
function answer(bytes: Uint8Array): Uint8Array[] {
  const fn = bytes[5];
  const reply = (f: number, data: number[]) => [encodeFrame(MODEL.axeFx3, f, data)];
  switch (fn) {
    case FN.presetName:
      return reply(FN.presetName, [...to14(42), ...name('Brit Crunch')]);
    case FN.scene:
      return reply(FN.scene, [2]);
    case FN.sceneName:
      return reply(FN.sceneName, [2, ...name('Lead')]);
    case FN.tempo:
      return reply(FN.tempo, to14(120));
    case FN.status:
      return reply(FN.status, [58, 0, 0x40, 62, 0, 0x41]);
    default:
      return [];
  }
}

function setup() {
  const transport = createFakeTransport();
  const clock = new FakeClock();
  const spike = new MidiSpike({ transport, clock, log: silent });
  return { transport, clock, spike };
}

describe('MidiSpike', () => {
  it('waits for the unit, stays quiet, then asks for the state one request at a time', () => {
    const { transport, clock, spike } = setup();
    spike.start();
    expect(spike.snapshot.state).toBe('no-unit');

    transport.ports = { inputs: [UNIT], outputs: [UNIT] };
    clock.advance(2000);
    expect(spike.snapshot.state).toBe('quiet');
    expect(transport.opened).toEqual({ output: UNIT, inputs: [UNIT] });

    clock.advance(2999);
    expect(transport.sent).toHaveLength(0);
    clock.advance(1);
    expect(spike.snapshot.state).toBe('live');
    expect(transport.sent).toHaveLength(1);
    clock.advance(30 * 5);
    expect(transport.sent.map((b) => b[5])).toEqual([
      FN.presetName,
      FN.scene,
      FN.sceneName,
      FN.tempo,
      FN.status,
      FN.looper,
    ]);
  });

  it('shows what the unit answers', () => {
    const { transport, clock, spike } = setup();
    transport.ports = { inputs: [UNIT], outputs: [UNIT] };
    transport.respond = answer;
    spike.start();
    clock.advance(4000);
    expect(spike.snapshot).toMatchObject({
      state: 'live',
      preset: 42,
      presetName: 'Brit Crunch',
      scene: 2,
      sceneName: 'Lead',
      tempo: 120,
      blocks: 2,
    });
    expect(spikeTitle(spike.snapshot)).toBe('P 042\nBrit Crunc\nScene 3\n5 msgs');
  });

  it('asks again on a tap without queueing a request twice', () => {
    const { transport, clock, spike } = setup();
    transport.ports = { inputs: [UNIT], outputs: [UNIT] };
    spike.start();
    clock.advance(3000);
    spike.refresh();
    spike.refresh();
    clock.advance(1000);
    // The first batch was under way: only the preset name, already sent, goes in once more.
    expect(transport.sent).toHaveLength(7);
    expect(decodeMessage(transport.sent[6] ?? new Uint8Array())?.kind).toBe('presetName');
  });

  it('closes the port when the unit goes away and opens it again when it is back', () => {
    const { transport, clock, spike } = setup();
    transport.ports = { inputs: [UNIT], outputs: [UNIT] };
    spike.start();
    clock.advance(3000);
    transport.ports = { inputs: [], outputs: [] };
    clock.advance(2000);
    expect(spike.snapshot.state).toBe('no-unit');
    expect(transport.isOpen).toBe(false);
    transport.ports = { inputs: [UNIT], outputs: [UNIT] };
    clock.advance(2000);
    expect(spike.snapshot.state).toBe('quiet');
  });

  it('reports an addon that fails to load', () => {
    const { transport, spike } = setup();
    transport.failure = new Error('Failed to initialise RtMidi');
    spike.start();
    expect(spike.snapshot).toMatchObject({
      state: 'no-addon',
      error: 'Failed to initialise RtMidi',
    });
    expect(spikeTitle(spike.snapshot)).toContain('addon');
  });
});
