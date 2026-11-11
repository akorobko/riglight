import { describe, expect, it } from 'vitest';
import { AxeFxConnection } from '@riglight/axefx';
import { createLoopback, FakeClock } from '@riglight/midi';
import { T } from '@riglight/model';
import { formatEntry, runCommand, TrafficStats } from '../src/watch.ts';

describe('watch', () => {
  it('prints store entries with block names', () => {
    expect(formatEntry({ target: T.bypassed(58), value: true, state: 'confirmed' })).toBe(
      'Amp 1 (58) bypassed',
    );
    expect(formatEntry({ target: T.channel(71), value: 1, state: 'pending' })).toBe(
      'Delay 2 (71) channel B (pending)',
    );
    expect(formatEntry({ target: T.channels(201), value: 1, state: 'confirmed' })).toBe(
      'Block 201 (201) has 1 channel',
    );
    expect(formatEntry({ target: T.scene, value: 0, state: 'confirmed' })).toBe('scene 1');
    expect(formatEntry({ target: T.looper, value: 3, state: 'confirmed' })).toBe(
      'looper bits 000011',
    );
  });

  it('runs typed commands only when connected and live', () => {
    const clock = new FakeClock();
    const { host } = createLoopback({ clock });
    const connection = new AxeFxConnection(host, { clock });
    expect(runCommand(connection, 'scene 2')).toBe('Not connected.');
    expect(runCommand(connection, 'help')).toMatch(/^Commands/);
    connection.start();
    expect(runCommand(connection, 'scene 2')).toBe('not sent: the connection is idle');
    expect(runCommand(connection, 'scene 9')).toMatch(/scene must be/);
    expect(runCommand(connection, 'dance')).toMatch(/Unknown command/);
    connection.stop();
  });

  it('measures reply times and counts ignored traffic', () => {
    const stats = new TrafficStats();
    stats.out(0);
    stats.in(2, true);
    stats.in(3, false);
    expect(stats.summary()).toBe(
      "1 sent, 1 used, 1 ignored (other clients' traffic)\nreply time: median 2.0 ms, 99th percentile 2.0 ms, max 2.0 ms",
    );
  });
});
