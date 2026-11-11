import {
  createLoopback,
  decodeMessage,
  FakeClock,
  requests,
  type MidiInputMessage,
} from '@riglight/midi';
import { describe, expect, it } from 'vitest';
import {
  DIN_PORT,
  LATENCY,
  loopbackLink,
  sampleLatency,
  seededRandom,
  Simulator,
  tunerReading,
  type SimulatorOptions,
} from '../src/index.ts';

const q = requests();

function setup(options: SimulatorOptions = {}) {
  const clock = new FakeClock();
  const loop = createLoopback({ clock, latencyMs: 0 });
  const sim = new Simulator(loopbackLink(loop), { clock, latency: 'none', ...options });
  const got: MidiInputMessage[] = [];
  loop.host.onMessage((m) => got.push(m));
  const open = () => {
    const inputs = sim.din === undefined ? [sim.usbPort] : [sim.usbPort, sim.din];
    loop.host.open({ output: sim.usbPort, inputs });
  };
  if (sim.ports().outputs.includes(sim.usbPort)) open();
  const kinds = (port?: string) =>
    got
      .filter((m) => port === undefined || m.port === port)
      .map((m) => decodeMessage(m.bytes)?.kind ?? 'midi');
  return { clock, loop, sim, got, open, kinds };
}

describe('Simulator ports and power', () => {
  it('lists the USB port, the MIDI interface and other devices', () => {
    const { sim } = setup({
      din: DIN_PORT,
      otherPorts: { inputs: ['Keyboard'], outputs: ['Keyboard'] },
    });
    expect(sim.ports()).toEqual({
      inputs: ['Axe-Fx III', DIN_PORT, 'Keyboard'],
      outputs: ['Axe-Fx III', 'Keyboard'],
    });
  });

  it('answers after the reply time, in order', () => {
    const { clock, loop, sim, kinds } = setup({ latency: 'usb' });
    loop.host.send(q.queryPresetName());
    loop.host.send(q.queryScene());
    loop.host.send(q.queryTempo());
    expect(kinds()).toEqual([]);
    clock.advance(500);
    expect(kinds()).toEqual(['presetName', 'scene', 'tempo']);
    expect(sim.stats.sent).toBe(3);
  });

  it('loses replies in flight when the cable is pulled, and the port disappears', () => {
    const { clock, loop, sim, kinds } = setup({ faults: { extraLatencyMs: 10 } });
    loop.host.send(q.queryScene());
    sim.unplug();
    expect(loop.host.listPorts().outputs).toEqual([]);
    clock.advance(50);
    expect(kinds()).toEqual([]);
    sim.plug();
    expect(loop.host.listPorts().outputs).toEqual(['Axe-Fx III']);
  });

  it('answers nothing while booting and comes back on the last preset without edits', () => {
    const { clock, loop, sim, kinds, open } = setup({ bootMs: 2000 });
    loop.host.send(q.setScene(3));
    sim.front.renamePreset('Edited');
    clock.advance(1);
    expect(sim.state.scene).toBe(3);
    sim.powerOff();
    expect(loop.host.listPorts().inputs).toEqual([]);
    sim.powerOn();
    open();
    loop.host.send(q.queryScene());
    clock.advance(100);
    expect(kinds()).toEqual([]);
    expect(sim.booting).toBe(true);
    clock.advance(2000);
    expect(sim.booting).toBe(false);
    loop.host.send(q.queryPresetName());
    loop.host.send(q.queryScene());
    clock.advance(10);
    expect(kinds()).toEqual(['presetName', 'scene']);
    expect(sim.state.loaded.name).toBe('Studio Clean');
    expect(sim.state.scene).toBe(0);
    expect(sim.globalsWereReset).toBe(false);
  });

  it('counts a flood only after the boot starts and only beyond the limit', () => {
    const clock = new FakeClock();
    const loop = createLoopback({ clock, latencyMs: 0 });
    const sim = new Simulator(loopbackLink(loop), {
      clock,
      latency: 'none',
      off: true,
      floodLimit: 3,
    });
    sim.state.settings.sendRealtimeSysex = true;
    let resets = 0;
    sim.on('globalsReset', () => resets++);
    sim.powerOn();
    loop.host.open({ output: sim.usbPort, inputs: [sim.usbPort] });
    for (let i = 0; i < 3; i++) loop.host.send(q.queryPresetName());
    clock.advance(1);
    expect(resets).toBe(0);
    loop.host.send(q.queryPresetName());
    clock.advance(1);
    expect(resets).toBe(1);
    expect(sim.state.settings.sendRealtimeSysex).toBe(false);
  });
});

describe('Simulator 5-pin Out', () => {
  it('sends the tempo beat and the tuner only with Send Realtime SysEx on and an interface wired', () => {
    const { clock, sim, kinds } = setup({ din: DIN_PORT });
    sim.front.tuner(true);
    clock.advance(2000);
    expect(kinds()).toEqual([]);
    sim.state.settings.sendRealtimeSysex = true;
    clock.advance(1000);
    const din = kinds(DIN_PORT);
    expect(din.filter((k) => k === 'tempoBeat')).toHaveLength(2);
    expect(din.filter((k) => k === 'tuner').length).toBeGreaterThanOrEqual(19);
    expect(kinds('Axe-Fx III')).toEqual([]);
  });

  it('follows the tempo for the beat', () => {
    const { clock, sim, kinds } = setup({ din: DIN_PORT });
    sim.state.settings.sendRealtimeSysex = true;
    sim.front.tempo(240);
    clock.advance(500); // the beat scheduled at 120 BPM
    clock.advance(1000);
    expect(kinds(DIN_PORT).filter((k) => k === 'tempoBeat').length).toBeGreaterThanOrEqual(4);
  });

  it('sends nothing on the 5-pin Out without an interface', () => {
    const { clock, sim, kinds } = setup();
    sim.state.settings.sendRealtimeSysex = true;
    sim.state.settings.sendMidiPc = true;
    sim.front.tuner(true);
    sim.front.loadPreset(2);
    clock.advance(2000);
    expect(kinds()).toEqual([]);
  });

  it('sends a program change on a front-panel preset load with Send MIDI PC on', () => {
    const { clock, sim, got: messages } = setup({ din: DIN_PORT });
    sim.state.settings.sendMidiPc = true;
    sim.front.loadPreset(2);
    clock.advance(0);
    expect(messages.map((m) => [m.port, [...m.bytes]])).toEqual([
      [DIN_PORT, [0xb0, 0x00, 0x00]],
      [DIN_PORT, [0xc0, 0x02]],
    ]);
  });
});

describe('Simulator faults', () => {
  it('drops requests and replies at the given rates, repeatably', () => {
    const run = () => {
      const { clock, loop, sim } = setup({
        faults: { dropRequests: 0.2, dropReplies: 0.2 },
        seed: 7,
      });
      for (let i = 0; i < 200; i++) loop.host.send(q.queryScene());
      clock.advance(10);
      return sim.stats;
    };
    const a = run();
    expect(a.droppedRequests).toBeGreaterThan(20);
    expect(a.droppedReplies).toBeGreaterThan(15);
    expect(a.sent + a.droppedReplies + a.droppedRequests).toBe(200);
    expect(run()).toEqual(a);
  });

  it('answers nothing while silent', () => {
    const { clock, loop, sim, kinds } = setup();
    sim.setFaults({ silent: true });
    loop.host.send(q.queryScene());
    clock.advance(10);
    expect(kinds()).toEqual([]);
    sim.setFaults({ silent: false });
    loop.host.send(q.queryScene());
    clock.advance(10);
    expect(kinds()).toEqual(['scene']);
  });

  it('draws reply times like the hardware check: median 1.4 ms, p99 18 ms, max 102 ms', () => {
    const r = seededRandom(3);
    const times = Array.from({ length: 20000 }, () => sampleLatency(LATENCY.usb, r())).sort(
      (a, b) => a - b,
    );
    expect(times[10000]).toBeCloseTo(1.4, 1);
    expect(times[19800]).toBeGreaterThan(15);
    expect(times[19800]).toBeLessThan(21);
    expect(times.at(-1)).toBeLessThanOrEqual(102);
  });

  it('rejects impossible fault values', () => {
    const { sim } = setup();
    expect(() => {
      sim.setFaults({ dropReplies: 2 });
    }).toThrow(RangeError);
  });
});

describe('Simulator with Axe-Edit', () => {
  it('sends the editor hello, then about 110 messages a second, until the editor quits', () => {
    const { clock, sim, got: messages } = setup();
    sim.editor(true);
    clock.advance(1300);
    const fns = messages.map((m) => m.bytes[5]);
    expect(fns.slice(0, 4)).toEqual([0x64, 0x08, 0x47, 0x01]);
    expect(fns.filter((f) => f === 0x01).length).toBeGreaterThan(100);
    sim.editor(false);
    const n = messages.length;
    clock.advance(1000);
    expect(messages.length).toBe(n);
  });
});

describe('tuner signals', () => {
  it('walks the strings in standard tuning and settles into tune', () => {
    expect(tunerReading('tuning', 0)).toMatchObject({ note: 4, string: 0 });
    expect(tunerReading('tuning', 3100)).toMatchObject({ note: 9, string: 1 });
    expect(Math.abs(tunerReading('tuning', 2900)?.cents ?? 99)).toBeLessThanOrEqual(3);
    expect(tunerReading('sweep', 0)?.cents).toBe(-50);
    expect(tunerReading('sweep', 2000)?.cents).toBe(50);
    expect(tunerReading('none', 0)).toBeUndefined();
  });
});
