import {
  decodeMessage,
  encodeFrame,
  MODEL,
  presetSelect,
  requests,
  type Message,
} from '@riglight/midi';
import { describe, expect, it } from 'vitest';
import { demoState, pressLooper, SimUnit, type Emission } from '../src/index.ts';

const q = requests();
const decoded = (out: readonly Emission[]): (Message | undefined)[] =>
  out.map((e) => decodeMessage(e.bytes));

function unit(options: ConstructorParameters<typeof SimUnit>[1] = {}) {
  return new SimUnit(demoState(), options);
}

describe('SimUnit queries', () => {
  it('answers the current preset, stored names and scenes of the demo rig', () => {
    const u = unit();
    expect(decoded(u.receive(q.queryPresetName()).out)).toEqual([
      { kind: 'presetName', preset: 0, name: 'Studio Clean' },
    ]);
    expect(decoded(u.receive(q.queryPresetName(2)).out)).toEqual([
      { kind: 'presetName', preset: 2, name: 'Ambient Swells' },
    ]);
    expect(decoded(u.receive(q.queryPresetName(500)).out)).toEqual([
      { kind: 'presetName', preset: 500, name: 'Preset 500' },
    ]);
    expect(decoded(u.receive(q.querySceneName()).out)).toEqual([
      { kind: 'sceneName', scene: 0, name: 'Clean' },
    ]);
    expect(u.receive(q.queryPresetName(1024)).out).toEqual([]);
  });

  it('gives no answer for a block the preset does not have, another model or a bad checksum', () => {
    const u = unit();
    expect(u.receive(q.queryBypass(150)).out).toEqual([]);
    expect(u.receive(requests(MODEL.fm3).queryScene()).out).toEqual([]);
    const bad = q.queryScene();
    bad[bad.length - 2] = (bad[bad.length - 2] ?? 0) ^ 1;
    expect(u.receive(bad).handled).toEqual({ kind: 'ignored', why: 'bad checksum' });
    expect(u.receive(encodeFrame(MODEL.axeFx3, 0x55, [])).handled.kind).toBe('ignored');
  });
});

describe('SimUnit writes', () => {
  it('applies writes without an echo by default', () => {
    const u = unit();
    expect(u.receive(q.setScene(2)).out).toEqual([]);
    expect(u.state.scene).toBe(2);
    expect(u.receive(q.setBypass(70, true)).out).toEqual([]);
    expect(decoded(u.receive(q.queryBypass(70)).out)).toEqual([
      { kind: 'bypass', block: 70, bypassed: true },
    ]);
    u.receive(q.setTempo(97));
    expect(decoded(u.receive(q.queryTempo()).out)).toEqual([{ kind: 'tempo', bpm: 97 }]);
  });

  it('echoes writes when asked to', () => {
    const u = unit({ echoWrites: true });
    expect(decoded(u.receive(q.setScene(1)).out)).toEqual([{ kind: 'scene', scene: 1 }]);
    expect(decoded(u.receive(q.setChannel(58, 2)).out)).toEqual([
      { kind: 'channel', block: 58, channel: 2 },
    ]);
  });

  it('refuses out-of-range values', () => {
    const u = unit();
    expect(u.receive(q.setScene(8)).handled.kind).toBe('ignored');
    expect(u.receive(q.setChannel(37, 3)).handled.kind).toBe('command');
    expect(u.receive(q.setChannel(166, 1)).handled.kind).toBe('ignored');
    expect(u.receive(q.setTempo(300)).handled.kind).toBe('ignored');
    expect(u.state.loaded.tempo).toBe(120);
  });

  it('keeps bypass and channel per scene; a preset load drops edits', () => {
    const u = unit();
    // Studio Clean: the delay is bypassed in scenes 1, 2 and 4.
    const delay = () => decoded(u.receive(q.queryBypass(70)).out)[0];
    expect(delay()).toEqual({ kind: 'bypass', block: 70, bypassed: true });
    u.receive(q.setScene(2));
    expect(delay()).toEqual({ kind: 'bypass', block: 70, bypassed: false });
    u.receive(q.setBypass(70, true));
    u.receive(q.setScene(0));
    u.receive(q.setScene(2));
    expect(delay()).toEqual({ kind: 'bypass', block: 70, bypassed: true });
    u.receive(presetSelect(1));
    u.receive(presetSelect(0));
    u.receive(q.setScene(2));
    expect(delay()).toEqual({ kind: 'bypass', block: 70, bypassed: false });
  });

  it('selects presets with bank select and program change, in one message or two', () => {
    const u = unit();
    u.receive(presetSelect(3));
    expect(u.state.preset).toBe(3);
    expect(u.state.scene).toBe(1);
    u.receive(Uint8Array.of(0xb0, 0x00, 0x02));
    u.receive(Uint8Array.of(0xc0, 0x05));
    expect(u.state.preset).toBe(261);
    // Another MIDI channel is not for this unit.
    u.receive(presetSelect(2, 4));
    expect(u.state.preset).toBe(261);
    u.state.settings.midiChannel = 'omni';
    u.receive(presetSelect(2, 4));
    expect(u.state.preset).toBe(2);
  });

  it('sends a program change on the 5-pin Out on preset loads while Send MIDI PC is on', () => {
    const u = unit();
    expect(u.receive(presetSelect(1)).out).toEqual([]);
    u.state.settings.sendMidiPc = true;
    const out = u.receive(presetSelect(130)).out;
    expect(out.map((e) => [e.jack, [...e.bytes]])).toEqual([
      ['din', [0xb0, 0x00, 0x01]],
      ['din', [0xc0, 0x02]],
    ]);
    expect(u.front.loadPreset(2).every((e) => e.jack === 'din')).toBe(true);
  });

  it('sets the tempo from taps', () => {
    const u = unit();
    u.receive(q.tapTempo(), 0);
    u.receive(q.tapTempo(), 500);
    expect(u.state.loaded.tempo).toBe(120);
    u.receive(q.tapTempo(), 1000);
    u.receive(q.tapTempo(), 1600);
    expect(u.state.loaded.tempo).toBe(100);
    // A pause longer than 2.5 s starts over.
    u.receive(q.tapTempo(), 9000);
    expect(u.state.loaded.tempo).toBe(100);
  });

  it('runs the looper through record, play and overdub', () => {
    let bits = 0;
    bits = pressLooper(bits, 'record');
    expect(bits).toBe(0x01);
    bits = pressLooper(bits, 'record');
    expect(bits).toBe(0x02);
    bits = pressLooper(bits, 'record');
    expect(bits).toBe(0x06);
    bits = pressLooper(bits, 'reverse');
    expect(bits).toBe(0x16);
    bits = pressLooper(bits, 'play');
    expect(bits).toBe(0x10);
    const u = unit();
    u.receive(q.looperPress('record'));
    expect(decoded(u.receive(q.queryLooper()).out)[0]).toMatchObject({ state: { record: true } });
  });

  it('turns the tuner on and off', () => {
    const u = unit();
    u.receive(q.setTuner(true));
    expect(u.state.tuner).toBe(true);
    u.receive(q.setTuner(false));
    expect(u.state.tuner).toBe(false);
  });
});
