import { join } from 'node:path';
import { createLoopback, FakeClock, hex } from '@riglight/midi';
import { describe, expect, it } from 'vitest';
import { loopbackLink, readCapture, replay, replayedMessages } from '../src/index.ts';

const FIRST = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'fixtures',
  'captures',
  'axe-fx-iii-fw33.01-2026-11-11.jsonl',
);

describe('replay', () => {
  const capture = readCapture(FIRST);

  it('plays the received messages back byte for byte, with their timing', () => {
    const clock = new FakeClock();
    const loop = createLoopback({ clock, latencyMs: 0, ports: { inputs: [], outputs: [] } });
    const r = replay(loopbackLink(loop), capture, { clock, steps: ['scene-names'] });
    expect(loop.host.listPorts().inputs).toEqual(['Axe-Fx III']);
    loop.host.open({ output: 'Axe-Fx III', inputs: ['Axe-Fx III'] });
    const got: string[] = [];
    loop.host.onMessage((m) => got.push(hex(m.bytes)));
    const expected = replayedMessages(capture, { steps: ['scene-names'] });
    expect(r.length).toBe(8);
    clock.advance(1);
    // The first one went out at once (before the host opened); the rest follow their timing.
    const span = (expected.at(-1)?.t ?? 0) - (expected[0]?.t ?? 0);
    clock.advance(span / 2);
    expect(got.length).toBeGreaterThan(0);
    expect(got.length).toBeLessThan(7);
    clock.advance(span);
    expect(got).toEqual(expected.slice(1).map((m) => m.raw));
    expect(r.sent).toBe(8);
  });

  it('plays faster with a speed, and only what is asked for', () => {
    const clock = new FakeClock();
    const loop = createLoopback({ clock, latencyMs: 0 });
    loop.host.open({ output: 'Axe-Fx III', inputs: ['Axe-Fx III'] });
    const r = replay(loopbackLink(loop), capture, { clock, speed: 1000 });
    const all = replayedMessages(capture);
    const span = (all.at(-1)?.t ?? 0) - (all[0]?.t ?? 0);
    clock.advance(span / 1000 + 1);
    expect(r.sent).toBe(all.length);
    expect(() => replay(loopbackLink(loop), capture, { speed: 0 })).toThrow(RangeError);
  });
});
