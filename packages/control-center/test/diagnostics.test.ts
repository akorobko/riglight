import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@riglight/deck';
import { T } from '@riglight/model';
import { encodeFrame } from '@riglight/midi';
import { DIN_PORT } from '@riglight/simulator';
import { describe as describeBytes, PacketLog } from '../src/diagnostics.ts';
import { trySelect, TRY_SELECT_BACK_MS } from '../src/select.ts';
import { BEAT_STOPPED_AFTER_MS, setupChecks, type SetupCheck } from '../src/setup.ts';
import { simulatedRig } from './helpers.ts';

const bytes = (text: string): Uint8Array =>
  Uint8Array.from(text.split(' ').map((b) => Number.parseInt(b, 16)));

const check = (checks: readonly SetupCheck[], id: SetupCheck['id']): SetupCheck => {
  const c = checks.find((k) => k.id === id);
  if (!c) throw new Error(`no check ${id}`);
  return c;
};

describe('the MIDI log', () => {
  it('names messages in both directions', () => {
    expect(describeBytes(encodeFrame(0x10, 0x0c, [0x7f]), 'out')).toMatchObject({
      name: 'Scene',
      note: 'query',
    });
    expect(describeBytes(encodeFrame(0x10, 0x0c, [2]), 'out')).toMatchObject({
      name: 'Scene',
      note: 'scene 3',
    });
    expect(describeBytes(encodeFrame(0x10, 0x0c, [2]), 'in')).toMatchObject({
      name: 'Scene',
      note: 'scene 3',
    });
    expect(describeBytes(encodeFrame(0x10, 0x0e, [3]), 'out')).toMatchObject({
      name: 'Scene name',
      note: 'query',
    });
    expect(describeBytes(bytes('C0 7B'), 'out')).toEqual({
      name: 'Program Change',
      note: 'program 123, channel 1',
    });
    expect(describeBytes(bytes('B1 00 01'), 'out')).toEqual({
      name: 'Bank select',
      note: 'bank 1, channel 2',
    });
    expect(describeBytes(bytes('F0 00 01 74 10 10 F7'), 'in')).toMatchObject({
      name: 'Tap tempo',
      note: 'tempo beat',
    });
  });

  it('keeps the last messages only', () => {
    const log = new PacketLog(2);
    const e = {
      at: 0,
      dir: 'in' as const,
      name: 'Scene',
      bytes: '',
      note: '',
      push: false,
      poll: false,
      ignored: false,
    };
    log.add(e);
    log.add(e);
    log.add(e);
    expect(log.since(0).map((x) => x.n)).toEqual([2, 3]);
    expect(log.since(2).map((x) => x.n)).toEqual([3]);
    expect(log.last).toBe(3);
  });

  it('logs what goes to the simulated unit and back, polls marked', () => {
    const { rig, diagnostics, run } = simulatedRig();
    rig.configure(DEFAULT_SETTINGS.connection);
    run(6000);
    const entries = diagnostics.log.since(0);
    expect(entries.some((e) => e.dir === 'out' && e.name === 'Firmware')).toBe(true);
    expect(entries.some((e) => e.dir === 'in' && e.note.startsWith('firmware 33.01'))).toBe(true);
    expect(entries.some((e) => e.poll)).toBe(true);
    const r = diagnostics.report();
    expect(r.link).toBe('live');
    expect(r.firmware).toBe('33.01');
    expect(r.rx.used).toBeGreaterThan(10);
    expect(r.reply?.median).toBeGreaterThanOrEqual(0);
  });

  it("counts Axe-Edit's traffic as ignored", () => {
    const { rig, unit, diagnostics, run } = simulatedRig();
    rig.configure(DEFAULT_SETTINGS.connection);
    run(6000);
    unit.editor(true);
    run(1000);
    const r = diagnostics.report();
    expect(r.rx.ignored).toBeGreaterThan(50);
    expect(diagnostics.log.since(0).some((e) => e.ignored && e.name === 'Editor (Axe-Edit)')).toBe(
      true,
    );
  });
});

describe('the Setup Assistant', () => {
  it('fails the port check without a unit, with what to do', () => {
    const { rig, unit, diagnostics, run } = simulatedRig();
    unit.unplug();
    rig.configure(DEFAULT_SETTINGS.connection);
    run(2000);
    const port = check(setupChecks(diagnostics.report()), 'port');
    expect(port.state).toBe('fail');
    expect(port.detail).toMatch(/No Axe-Fx, FM3 or FM9 port/);
    expect(port.hint?.join(' ')).toMatch(/USB driver/);
  });

  it('turns green over USB, with the preset select waiting for a try', () => {
    const { rig, diagnostics, run } = simulatedRig();
    rig.configure(DEFAULT_SETTINGS.connection);
    run(1000);
    expect(check(setupChecks(diagnostics.report()), 'reply')).toMatchObject({ state: 'wait' });
    run(5000);
    const checks = setupChecks(diagnostics.report());
    expect(check(checks, 'port')).toMatchObject({ state: 'ok', detail: 'Axe-Fx III, in and out.' });
    expect(check(checks, 'reply').state).toBe('ok');
    expect(check(checks, 'sync')).toMatchObject({ state: 'ok' });
    expect(check(checks, 'sync').detail).toMatch(/scene 1 of 8, \d+ blocks/);
    expect(check(checks, 'select')).toMatchObject({ state: 'wait', action: 'trySelect' });
    expect(check(checks, 'push')).toMatchObject({ state: 'info', tag: 'optional' });
    expect(check(checks, 'beat').state).toBe('skip');
    expect(check(checks, 'pc').state).toBe('skip');
  });

  it('confirms the preset select with Try it, and goes back to the preset loaded', () => {
    const { rig, clock, diagnostics, run } = simulatedRig();
    rig.configure(DEFAULT_SETTINGS.connection);
    run(6000);
    const before = rig.store.value(T.presetNumber);
    expect(trySelect(rig, clock)).toBe(true);
    run(1000);
    expect(check(setupChecks(diagnostics.report()), 'select')).toMatchObject({ state: 'ok' });
    run(TRY_SELECT_BACK_MS + 1000);
    expect(rig.store.value(T.presetNumber)).toBe(before);
    expect(diagnostics.report().selects).toMatchObject({ sent: 2, ok: 2, failed: 0 });
  });

  it('says to set the MIDI channel when the unit does not follow', () => {
    const { rig, unit, clock, diagnostics, run } = simulatedRig();
    unit.state.settings.midiChannel = 4;
    rig.configure(DEFAULT_SETTINGS.connection);
    run(6000);
    expect(trySelect(rig, clock)).toBe(true);
    run(4000);
    const select = check(setupChecks(diagnostics.report()), 'select');
    expect(select.state).toBe('fail');
    expect(select.hint?.[0]).toMatch(/MIDI Channel: 1/);
    expect(select.action).toBe('trySelect');
  });

  it('waits for the beat on the 5-pin input, then shows Real time', () => {
    const { rig, unit, diagnostics, run } = simulatedRig({ din: DIN_PORT });
    rig.configure({ ...DEFAULT_SETTINGS.connection, pushInput: DIN_PORT });
    run(6000);
    let checks = setupChecks(diagnostics.report());
    expect(check(checks, 'push')).toMatchObject({ state: 'ok' });
    expect(check(checks, 'beat')).toMatchObject({ state: 'wait' });
    expect(check(checks, 'beat').hint?.[0]).toMatch(/Send Realtime SysEx: On/);
    unit.state.settings.sendRealtimeSysex = true;
    unit.state.settings.sendMidiPc = true;
    run(2000);
    unit.front.loadPreset(1);
    run(500);
    checks = setupChecks(diagnostics.report());
    expect(check(checks, 'beat').state).toBe('ok');
    expect(check(checks, 'beat').detail).toMatch(/Updates: Real time/);
    expect(check(checks, 'pc').state).toBe('ok');
    expect(diagnostics.log.since(0).some((e) => e.push && e.note === 'tempo beat')).toBe(true);
    // Switched off on the unit: the beat stops, and the check says so.
    unit.state.settings.sendRealtimeSysex = false;
    run(BEAT_STOPPED_AFTER_MS + 1000);
    const beat = check(setupChecks(diagnostics.report()), 'beat');
    expect(beat.state).toBe('fail');
    expect(beat.detail).toMatch(/The beat stopped \d+ s ago/);
    expect(beat.hint?.[0]).toMatch(/Send Realtime SysEx: On/);
  });

  it('fails the 5-pin check when the interface set is not there', () => {
    const { rig, diagnostics, run } = simulatedRig();
    rig.configure({ ...DEFAULT_SETTINGS.connection, pushInput: 'Gone Interface' });
    run(6000);
    expect(check(setupChecks(diagnostics.report()), 'push')).toMatchObject({
      state: 'fail',
      detail: 'Gone Interface is not on this computer now.',
    });
  });
});
