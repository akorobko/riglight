// The real adaptor (packages/axefx's AxeFxConnection) against the simulator, end to end, on a
// fake clock: the scenarios the M1 hardware check covered, plus the 5-pin ones the maintainer
// can't run yet and faults that are hard to make on purpose.

import { createLoopback, FakeClock } from '@riglight/midi';
import { AxeFxConnection, type ConnectOptions } from '@riglight/axefx';
import { T } from '@riglight/model';
import { describe, expect, it } from 'vitest';
import { DIN_PORT, loopbackLink, Simulator, type SimulatorOptions } from '../src/index.ts';

function setup(sim: SimulatorOptions = {}, client: ConnectOptions = {}) {
  const clock = new FakeClock();
  const loop = createLoopback({ clock, latencyMs: 0, ports: { inputs: [], outputs: [] } });
  const unit = new Simulator(loopbackLink(loop), { clock, ...sim });
  const connection = new AxeFxConnection(loop.host, { clock, ...client });
  const states: string[] = [];
  const failures: string[] = [];
  let used = 0;
  let ignored = 0;
  connection.on('state', (s) => states.push(s));
  connection.on('commandFailed', (target, value, reason) =>
    failures.push(`${target.scope} ${String(value)}: ${reason}`),
  );
  connection.on('traffic', (t) => {
    if (t.dir === 'in') {
      if (t.used === true) used++;
      else ignored++;
    }
  });
  connection.start();
  const store = connection.store;
  /** Advances in small steps, as the hardware's polls interleave with front-panel changes. */
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += 10) clock.advance(Math.min(10, ms - t));
  };
  return {
    clock,
    loop,
    unit,
    connection,
    store,
    states,
    failures,
    run,
    traffic: () => ({ used, ignored }),
  };
}

describe('the adaptor against the simulator', () => {
  it('syncs the demo rig and goes live', () => {
    const { store, states, run, connection } = setup();
    run(6000);
    expect(states).toEqual(['probing', 'syncing', 'live']);
    expect(store.value(T.presetNumber)).toBe(0);
    expect(store.value(T.presetName)).toBe('Studio Clean');
    expect(store.value(T.firmware)).toBe('33.01');
    expect(store.value(T.sceneName(4))).toBe('Solo');
    expect(store.value(T.sceneName(7))).toBe('Scene 8');
    expect(store.value(T.tempo)).toBe(120);
    expect(store.value(T.bypassed(70))).toBe(true);
    expect(store.value(T.channels(58))).toBe(4);
    expect(connection.client?.profile.model).toBe('Axe-Fx III');
  });

  it('shows front-panel changes within a poll', () => {
    const { unit, store, run, connection } = setup();
    const presetChanges: number[] = [];
    connection.on('presetChanged', (p) => presetChanges.push(p));
    run(6000);
    unit.front.scene(2);
    run(300);
    expect(store.value(T.scene)).toBe(2);
    expect(store.value(T.bypassed(70))).toBe(false);
    unit.front.bypass(46);
    run(300);
    expect(store.value(T.bypassed(46))).toBe(true);
    unit.front.loadPreset(2);
    run(600);
    expect(presetChanges).toEqual([2]);
    expect(store.value(T.presetName)).toBe('Ambient Swells');
    expect(store.value(T.sceneName(1))).toBe('Shimmer');
    expect(store.value(T.tempo)).toBe(76);
    // Blocks of the old preset are gone.
    expect(store.value(T.bypassed(46))).toBeUndefined();
    expect(store.value(T.bypassed(110))).toBe(true);
  });

  it('confirms writes without an echo', () => {
    const { connection, store, run, failures } = setup();
    run(6000);
    const client = connection.client;
    if (!client) throw new Error('not connected');
    client.setScene(3);
    expect(store.isPending(T.scene)).toBe(true);
    client.toggleBypass(66);
    client.setChannel(58, 3);
    client.setTempo(140);
    run(500);
    expect(store.get(T.scene)).toMatchObject({ value: 3, state: 'confirmed' });
    expect(store.get(T.bypassed(66))).toMatchObject({ value: true, state: 'confirmed' });
    expect(store.get(T.channel(58))).toMatchObject({ value: 3, state: 'confirmed' });
    expect(store.get(T.tempo)).toMatchObject({ value: 140, state: 'confirmed' });
    client.selectPreset(1);
    run(1000);
    expect(store.value(T.presetName)).toBe('Plexi Crunch');
    expect(failures).toEqual([]);
  });

  it('confirms writes with an echo too', () => {
    const { connection, store, run, failures } = setup({ unit: { echoWrites: true } });
    run(6000);
    connection.client?.setScene(5);
    connection.client?.toggleBypass(42);
    run(500);
    expect(store.get(T.scene)).toMatchObject({ value: 5, state: 'confirmed' });
    expect(store.get(T.bypassed(42))).toMatchObject({ value: true, state: 'confirmed' });
    expect(failures).toEqual([]);
  });

  it('corrects a write that was lost on the way', () => {
    const { unit, connection, store, run } = setup();
    run(6000);
    unit.setFaults({ dropRequests: 1 });
    connection.client?.setScene(3);
    run(100);
    unit.setFaults({ dropRequests: 0 });
    run(1500);
    expect(store.get(T.scene)).toMatchObject({ value: 0, state: 'confirmed' });
  });

  it('ignores Axe-Edit’s traffic and stays live with hardware reply times', () => {
    const { unit, store, states, run, traffic, connection, failures } = setup({
      latency: 'usb',
      seed: 11,
    });
    unit.editor(true);
    run(6000);
    expect(states).toEqual(['probing', 'syncing', 'live']);
    run(60_000);
    unit.front.scene(4);
    connection.client?.toggleBypass(70);
    run(500);
    expect(states).toEqual(['probing', 'syncing', 'live']);
    expect(store.value(T.scene)).toBe(4);
    expect(store.get(T.bypassed(70))).toMatchObject({ state: 'confirmed' });
    expect(failures).toEqual([]);
    const { used, ignored } = traffic();
    expect(ignored).toBeGreaterThan(6000);
    expect(used).toBeGreaterThan(500);
  });

  it('closes when the cable is pulled and syncs again when it is back', () => {
    const { unit, states, run, store } = setup();
    run(6000);
    unit.unplug();
    run(1500);
    expect(states.at(-1)).toBe('idle');
    unit.front.loadPreset(3);
    unit.plug();
    run(6000);
    expect(states.slice(-3)).toEqual(['probing', 'syncing', 'live']);
    expect(store.value(T.presetName)).toBe('Big Rig (21 blocks)');
    expect(store.value(T.scene)).toBe(1);
  });

  it('waits out a power cycle without flooding the booting unit', () => {
    const { unit, states, run } = setup({ bootMs: 2500 });
    run(6000);
    unit.restart(2000);
    run(10_000);
    expect(states.slice(-3)).toEqual(['probing', 'syncing', 'live']);
    expect(unit.globalsWereReset).toBe(false);
    expect(unit.stats.duringBoot).toBe(0);
  });

  it('a client without the quiet start would flood the booting unit (the guard matters)', () => {
    const { unit, run } = setup(
      { bootMs: 2500, floodLimit: 5 },
      { quietStartMs: 0, probeIntervalMs: 100 },
    );
    run(3000);
    unit.restart(3000);
    run(6000);
    expect(unit.globalsWereReset).toBe(true);
  });

  it('turns stale when the unit stops answering, and live again when it answers', () => {
    const { unit, states, run, store } = setup();
    run(6000);
    unit.setFaults({ silent: true });
    run(5000);
    expect(states.at(-1)).toBe('stale');
    expect(store.value(T.presetName)).toBe('Studio Clean');
    unit.setFaults({ silent: false });
    run(2000);
    expect(states.slice(-2)).toEqual(['syncing', 'live']);
  });

  it('survives lost replies', () => {
    const { unit, states, run, store } = setup({ faults: { dropReplies: 0.05 }, seed: 5 });
    run(6000);
    run(30_000);
    unit.front.scene(6);
    run(1000);
    expect(states.filter((s) => s === 'stale')).toEqual([]);
    expect(store.value(T.scene)).toBe(6);
  });
});

describe('the adaptor with a 5-pin input', () => {
  const sim = (): SimulatorOptions => ({ din: DIN_PORT });
  const client: ConnectOptions = { pushInput: DIN_PORT, updates: 'auto' };

  it('switches to Real time on the beat and back to Polling when it stops', () => {
    const { unit, connection, run } = setup(sim(), client);
    const modes: string[] = [];
    connection.on('mode', (m) => modes.push(m));
    run(6000);
    expect(connection.client?.mode).toBe('polling');
    unit.state.settings.sendRealtimeSysex = true;
    run(2000);
    expect(modes).toEqual(['realtime']);
    expect(connection.store.live.beatAt).toBeDefined();
    unit.state.settings.sendRealtimeSysex = false;
    run(4000);
    expect(modes).toEqual(['realtime', 'polling']);
  });

  it('shows the tuner from the 5-pin input', () => {
    const { unit, connection, run } = setup(sim(), client);
    unit.state.settings.sendRealtimeSysex = true;
    run(6000);
    connection.client?.setTuner(true);
    run(200);
    expect(connection.store.live.tuner).toMatchObject({ note: 4, string: 0 });
    run(3000);
    expect(connection.store.live.tuner).toMatchObject({ note: 9, string: 1 });
  });

  it('reads a front-panel preset change at once when Send MIDI PC is on', () => {
    const { unit, connection, run, store } = setup(sim(), { ...client, updates: 'realtime' });
    unit.state.settings.sendMidiPc = true;
    unit.state.settings.sendRealtimeSysex = true;
    run(6000);
    expect(connection.client?.mode).toBe('realtime');
    // Let the 1 s preset poll go by, so only the program change can explain a quick read.
    run(1000);
    unit.front.loadPreset(1);
    run(100);
    expect(store.value(T.presetName)).toBe('Plexi Crunch');
  });
});
