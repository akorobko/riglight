import { createLoopback, FakeClock } from '@riglight/midi';
import { describe, expect, it } from 'vitest';
import { loopbackLink, Simulator } from '../src/index.ts';
import { COMMANDS, runCommand, status } from '../src/cli.ts';

function sim() {
  const clock = new FakeClock();
  return new Simulator(loopbackLink(createLoopback({ clock })), { clock, din: 'MIDI In' });
}

describe('sim commands', () => {
  it('makes front-panel changes', () => {
    const s = sim();
    expect(runCommand(s, 'preset 2')).toBe('loaded preset 2 "Ambient Swells"');
    expect(runCommand(s, 'scene 2')).toBe('scene 2 "Shimmer"');
    expect(runCommand(s, 'bypass 110')).toBe('block 110 bypassed');
    expect(runCommand(s, 'bypass 999')).toBe('no block 999 in this preset');
    expect(runCommand(s, 'channel 66 C')).toBe('block 66 channel C');
    expect(s.state.loaded.blocks.find((b) => b.block === 66)?.channel[1]).toBe(2);
    expect(runCommand(s, 'tempo 90')).toBe('tempo 90 BPM');
    expect(runCommand(s, 'tuner on')).toBe('tuner on');
    expect(runCommand(s, 'looper record')).toBe('looper bits 000001');
    expect(runCommand(s, 'rename My Tone')).toBe('preset 2 is now "My Tone"');
  });

  it('plugs, powers, opens the editor and sets faults', () => {
    const s = sim();
    expect(runCommand(s, 'unplug')).toBe('USB cable pulled');
    expect(status(s)).toMatch(/^unit on, unplugged/);
    runCommand(s, 'plug');
    runCommand(s, 'off');
    expect(status(s)).toMatch(/^unit off/);
    runCommand(s, 'on');
    expect(status(s)).toMatch(/^unit booting/);
    expect(runCommand(s, 'editor on')).toBe('Axe-Edit connected');
    expect(runCommand(s, 'faults dropReplies=0.5 silent=1')).toBe(
      'faults {"dropRequests":0,"dropReplies":0.5,"extraLatencyMs":0,"silent":true}',
    );
    expect(runCommand(s, 'faults dropReplies=5')).toMatch(/RangeError/);
    expect(runCommand(s, 'realtime on')).toBe('Send Realtime SysEx on');
    expect(status(s)).toMatch(/5-pin MIDI In; Send Realtime SysEx on/);
    expect(runCommand(s, 'help')).toBe(COMMANDS);
    expect(runCommand(s, 'dance')).toMatch(/unknown command/);
  });
});
