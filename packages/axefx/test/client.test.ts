import { describe, expect, it } from 'vitest';
import { encodeFrame, fromHex, hex } from '@riglight/midi';
import { T } from '@riglight/model';
import type { Command, Request } from '../src/index.ts';
import { rig } from './unit.ts';

const types = (xs: readonly (Request | Command | undefined)[]) => xs.map((x) => x?.type);

describe('AxeFxClient connection', () => {
  it('stays quiet for 3 s after start, then probes, syncs and goes live', () => {
    const { clock, unit, client, store, states } = rig();
    client.start();
    clock.advance(2999);
    expect(unit.received).toEqual([]);
    expect(client.state).toBe('idle');
    clock.advance(1);
    expect(client.state).toBe('probing');
    clock.advance(1000);
    expect(states).toEqual(['probing', 'syncing', 'live']);
    expect(types(unit.received).slice(0, 15)).toEqual([
      'preset',
      'firmware',
      'preset',
      'scene',
      ...Array<string>(8).fill('sceneName'),
      'status',
      'tempo',
      'looper',
    ]);
    expect(store.value(T.firmware)).toBe('33.01');
    expect(store.value(T.presetNumber)).toBe(1);
    expect(store.value(T.presetName)).toBe('Twd Champ* -CX2');
    expect(store.value(T.sceneName(7))).toBe('Ambient');
    expect(store.value(T.channel(58))).toBe(1);
    expect(store.value(T.channels(201))).toBe(1);
    expect(store.value(T.bypassed(71))).toBe(true);
    expect(store.value(T.tempo)).toBe(120);
    expect(store.value(T.looper)).toBe(0);
    expect(store.connection).toBe('live');
  });

  it('sends one request at a time, paced', () => {
    const { clock, loop, client } = rig();
    const sentAt: number[] = [];
    loop.device.onMessage(() => sentAt.push(clock.now()));
    client.start();
    clock.advance(4000);
    const gaps = sentAt.slice(1).map((t, i) => t - (sentAt[i] ?? 0));
    // 1 ms out, 1 ms back, then 10 ms of rest.
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(12);
  });

  it('polls preset, scene and blocks every 250 ms and tempo and looper every second', () => {
    const { clock, unit, toLive } = rig();
    toLive();
    unit.received.length = 0;
    clock.advance(1000);
    const counts = new Map<string, number>();
    for (const t of types(unit.received)) counts.set(t ?? '?', (counts.get(t ?? '?') ?? 0) + 1);
    expect(Object.fromEntries(counts)).toEqual({
      preset: 4,
      scene: 4,
      status: 4,
      tempo: 1,
      looper: 1,
    });
  });

  it('shows front-panel changes within one poll', () => {
    const { clock, unit, store, toLive } = rig();
    toLive();
    unit.state.scene = 2;
    const blocks = unit.blocks().map((b) => (b.block === 71 ? { ...b, bypassed: false } : b));
    unit.state.blocks.set(1, blocks);
    unit.state.tempo = 135;
    clock.advance(300);
    expect(store.value(T.scene)).toBe(2);
    expect(store.value(T.bypassed(71))).toBe(false);
    clock.advance(1000);
    expect(store.value(T.tempo)).toBe(135);
  });

  it('resyncs on a preset change: clears the old blocks and reads the new preset', () => {
    const { clock, unit, client, store, toLive } = rig();
    toLive();
    const changed: number[] = [];
    client.on('presetChanged', (p) => changed.push(p));
    unit.state.preset = 2;
    unit.state.sceneNames[0] = 'Lead Clean';
    clock.advance(300);
    expect(changed).toEqual([2]);
    expect(store.value(T.presetName)).toBe('Lead');
    expect(store.value(T.sceneName(0))).toBe('Lead Clean');
    expect(store.get(T.bypassed(71))).toBeUndefined();
    expect(store.value(T.channel(58))).toBe(0);
    expect(client.state).toBe('live');
  });

  it('ignores replies meant for Axe-Edit and late replies', () => {
    const { clock, unit, loop, store, toLive } = rig();
    toLive();
    // The editor's private traffic and a reply to its own query, as in the capture.
    loop.device.send(fromHex('F0 00 01 74 10 64 00 00 71 F7'));
    loop.device.send(fromHex('F0 00 01 74 10 47 50 02 00 10 00 10 10 00 00 04 14 F7'));
    unit.push({ kind: 'scene', scene: 5 });
    unit.push({ kind: 'tempo', bpm: 200 });
    clock.advance(5);
    expect(store.value(T.scene)).toBe(0);
    expect(store.value(T.tempo)).toBe(120);
  });

  it('ignores replies from another model', () => {
    const { clock, loop, store, toLive } = rig();
    toLive();
    loop.device.send(encodeFrame(0x11, 0x0c, [4]));
    clock.advance(300);
    expect(store.value(T.scene)).toBe(0);
  });

  it('turns stale after 3 unanswered preset polls, keeps the values, and syncs when the unit answers again', () => {
    const { clock, unit, client, store, states, toLive } = rig();
    toLive();
    unit.silent = true;
    clock.advance(5000);
    expect(client.state).toBe('stale');
    expect(store.value(T.presetName)).toBe('Twd Champ* -CX2');
    unit.silent = false;
    unit.state.scene = 3;
    clock.advance(2000);
    expect(client.state).toBe('live');
    expect(store.value(T.scene)).toBe(3);
    expect(states.slice(-3)).toEqual(['stale', 'syncing', 'live']);
  });

  it('keeps probing while the unit does not answer', () => {
    const { clock, unit, client } = rig();
    unit.silent = true;
    client.start();
    clock.advance(10_000);
    expect(client.state).toBe('probing');
    // One probe a second, nothing more.
    expect(unit.received.length).toBeLessThanOrEqual(8);
  });

  it('stops: idle, timers gone, pending writes rolled back', () => {
    const { clock, unit, client, store, toLive } = rig();
    toLive();
    client.setScene(4);
    const failed: string[] = [];
    client.on('commandFailed', (_t, _v, reason) => failed.push(reason));
    client.stop();
    expect(client.state).toBe('idle');
    expect(failed).toEqual(['stopped']);
    expect(store.get(T.scene)).toMatchObject({ value: 0, state: 'confirmed' });
    clock.advance(5); // the scene command had already gone out
    unit.received.length = 0;
    clock.advance(5000);
    expect(unit.received).toEqual([]);
  });
});

describe('AxeFxClient writes', () => {
  it('shows a scene as pending, sends it, and confirms it with a query', () => {
    const { clock, unit, client, store, toLive } = rig();
    toLive();
    unit.received.length = 0;
    expect(client.setScene(3)).toBe(true);
    expect(store.get(T.scene)).toMatchObject({ value: 3, state: 'pending' });
    clock.advance(100);
    expect(unit.received[0]).toEqual({ type: 'setScene', scene: 3 });
    expect(store.get(T.scene)).toMatchObject({ value: 3, state: 'confirmed' });
  });

  it('takes the unit’s answer as a correction when it differs', () => {
    const { clock, unit, client, store, toLive } = rig();
    toLive();
    const failed: string[] = [];
    client.on('commandFailed', (_t, _v, reason) => failed.push(reason));
    unit.ignoreWrites = true;
    client.setScene(5);
    clock.advance(100);
    expect(store.get(T.scene)).toMatchObject({ value: 0, state: 'confirmed' });
    expect(failed).toEqual([]);
  });

  it('sets a channel within what the block has', () => {
    const { clock, unit, client, store, toLive } = rig();
    toLive();
    client.setChannel(58, 3);
    clock.advance(100);
    expect(store.get(T.channel(58))).toMatchObject({ value: 3, state: 'confirmed' });
    expect(unit.blocks().find((b) => b.block === 58)?.channel).toBe(3);
  });

  it('rolls back a write when the unit goes silent', () => {
    const { clock, unit, client, store, toLive } = rig();
    toLive();
    const failed: string[] = [];
    client.on('commandFailed', (t, v, reason) => failed.push(`${t.scope} ${String(v)} ${reason}`));
    unit.silent = true;
    client.setTempo(140);
    clock.advance(5000);
    expect(store.get(T.tempo)).toMatchObject({ value: 120, state: 'confirmed' });
    expect(failed).toEqual(['tempo 140 no confirmation']);
    expect(client.state).toBe('stale');
  });

  it('fails a write to a block the preset does not have', () => {
    const { clock, client, store, toLive } = rig();
    toLive();
    const failed: string[] = [];
    client.on('commandFailed', (_t, _v, reason) => failed.push(reason));
    client.setBypass(999, true);
    clock.advance(400);
    expect(store.get(T.bypassed(999))).toBeUndefined();
    expect(failed).toEqual(['no such block']);
  });

  it('rolls back a write when the confirming reply never comes but the unit stays up', () => {
    const { clock, unit, client, store, toLive } = rig({ slowPollMs: 60_000 });
    toLive();
    const failed: string[] = [];
    client.on('commandFailed', (_t, _v, reason) => failed.push(reason));
    unit.unanswered = (r) => r.type === 'tempo';
    client.setTempo(140);
    clock.advance(1200);
    expect(failed).toEqual(['no confirmation']);
    expect(store.get(T.tempo)).toMatchObject({ value: 120, state: 'confirmed' });
    expect(client.state).toBe('live');
  });

  it('toggles bypass from the store and refuses unknown blocks', () => {
    const { clock, client, store, toLive } = rig();
    toLive();
    expect(client.toggleBypass(71)).toBe(true);
    expect(client.toggleBypass(999)).toBe(false);
    clock.advance(100);
    expect(store.get(T.bypassed(71))).toMatchObject({ value: false, state: 'confirmed' });
  });

  it('selects a preset with bank select and program change, then resyncs', () => {
    const { clock, unit, loop, client, store, toLive } = rig({ midiChannel: 2 });
    toLive();
    const raw: string[] = [];
    loop.device.onMessage((b) => raw.push(hex(b)));
    client.selectPreset(300);
    expect(store.get(T.presetNumber)).toMatchObject({ value: 300, state: 'pending' });
    clock.advance(500);
    expect(raw).toContain('B2 00 02 C2 2C');
    expect(unit.state.preset).toBe(300);
    expect(store.get(T.presetNumber)).toMatchObject({ value: 300, state: 'confirmed' });
    expect(store.value(T.presetName)).toBe('Preset 300');
    expect(store.value(T.channel(58))).toBe(0);
    expect(store.get(T.bypassed(71))).toBeUndefined();
  });

  it('validates ranges and refuses writes unless live', () => {
    const { client, toLive } = rig();
    expect(client.setScene(1)).toBe(false);
    toLive();
    expect(() => client.setScene(8)).toThrow(RangeError);
    expect(() => client.selectPreset(1024)).toThrow(RangeError);
    expect(() => client.setChannel(201, 1)).toThrow(RangeError);
  });

  it('refreshes tempo after a tap and the looper after a button', () => {
    const { clock, unit, client, toLive } = rig();
    toLive();
    unit.received.length = 0;
    client.tapTempo();
    client.looperPress('record');
    client.setTuner(true);
    clock.advance(80);
    expect(types(unit.received).slice(0, 5)).toEqual([
      'tapTempo',
      'looperPress',
      'setTuner',
      'tempo',
      'looper',
    ]);
  });

  it('reads stored preset names in the background', () => {
    const { clock, client, store, toLive } = rig();
    toLive();
    client.readPresetName(0);
    clock.advance(50);
    expect(store.value(T.storedPresetName(0))).toBe('Clean');
    expect(store.value(T.storedPresetName(1))).toBe('Twd Champ* -CX2');
  });
});

describe('AxeFxClient updates setting', () => {
  const ports = { inputs: ['Axe-Fx III', 'MIDI Interface'], outputs: ['Axe-Fx III'] };
  const beat = { kind: 'tempoBeat' } as const;

  it('Auto switches to Real time while the beat arrives on the 5-pin input, and back after 3 s', () => {
    const { clock, unit, client, toLive } = rig({ pushInput: 'MIDI Interface' }, ports);
    toLive();
    const modes: string[] = [];
    client.on('mode', (m) => modes.push(m));
    expect(client.mode).toBe('polling');
    unit.push(beat, 'MIDI Interface');
    clock.advance(5);
    expect(modes).toEqual(['realtime']);
    unit.received.length = 0;
    for (let i = 0; i < 4; i++) {
      unit.push(beat, 'MIDI Interface');
      clock.advance(500);
    }
    // Polls slow to once a second.
    expect(types(unit.received).filter((t) => t === 'preset').length).toBeLessThanOrEqual(2);
    clock.advance(4000);
    expect(modes).toEqual(['realtime', 'polling']);
  });

  it('reads the blocks right after a scene change, not at the next slow poll', () => {
    const { clock, unit, client, store, toLive } = rig(
      { pushInput: 'MIDI Interface', updates: 'realtime' },
      ports,
    );
    toLive();
    // Just after a poll: the next one is a second away.
    unit.received.length = 0;
    while (!types(unit.received).includes('status')) clock.advance(10);
    clock.advance(50);
    unit.received.length = 0;
    // The new scene has block 71 engaged.
    unit.state.blocks.set(
      1,
      unit.blocks().map((b) => (b.block === 71 ? { ...b, bypassed: false } : b)),
    );
    expect(client.setScene(3)).toBe(true);
    clock.advance(300);
    expect(types(unit.received)).toEqual(['setScene', 'scene', 'status']);
    expect(store.value(T.scene)).toBe(3);
    expect(store.value(T.bypassed(71))).toBe(false);
  });

  it('Polling ignores the beat; Real time needs a 5-pin input', () => {
    const polling = rig({ pushInput: 'MIDI Interface', updates: 'polling' }, ports);
    polling.toLive();
    polling.unit.push(beat, 'MIDI Interface');
    polling.clock.advance(300);
    expect(polling.client.mode).toBe('polling');
    expect(polling.client.store.live.beatAt).toBeDefined();

    expect(rig({ updates: 'realtime' }).client.mode).toBe('polling');
    expect(rig({ updates: 'realtime', pushInput: 'MIDI Interface' }, ports).client.mode).toBe(
      'realtime',
    );
  });

  it('reads the preset at once on a program change from the 5-pin input', () => {
    const { clock, unit, loop, client, store, toLive } = rig(
      { pushInput: 'MIDI Interface', updates: 'realtime' },
      ports,
    );
    toLive();
    clock.advance(100);
    unit.state.preset = 2;
    loop.device.send(Uint8Array.of(0xc0, 0x02), 'MIDI Interface');
    clock.advance(30);
    expect(store.value(T.presetName)).toBe('Lead');
    expect(client.mode).toBe('realtime');
  });

  it('keeps the tuner reading beside the store', () => {
    const { clock, unit, store, toLive } = rig({ pushInput: 'MIDI Interface' }, ports);
    toLive();
    unit.push({ kind: 'tuner', note: 9, string: 4, cents: -3 }, 'MIDI Interface');
    clock.advance(2);
    expect(store.live.tuner).toEqual({ note: 9, string: 4, cents: -3, at: clock.now() - 1 });
  });
});
