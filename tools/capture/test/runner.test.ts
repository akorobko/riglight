import { describe, expect, it } from 'vitest';
import type { CaptureRecord, RxRecord, StepRecord } from '../src/records.ts';
import { Recorder, Runner, type Answer, type Io } from '../src/runner.ts';
import { AXE_FX_III_USB, bypassCandidate, type Script } from '../src/steps.ts';
import { summarize } from '../src/summary.ts';
import { fakeUnit, UNIT } from './unit.ts';

function harness(
  options: { confirm?: boolean; answers?: Answer[]; abortAt?: string; onAsk?: () => void } = {},
) {
  const { transport, state } = fakeUnit();
  transport.open({ output: UNIT, inputs: [UNIT] });
  let t = 0;
  const records: CaptureRecord[] = [];
  const controller = new AbortController();
  const answers = [...(options.answers ?? [])];
  const io: Io = {
    print: () => undefined,
    ask: () => {
      options.onAsk?.();
      return Promise.resolve(answers.shift() ?? 'enter');
    },
    confirm: () => Promise.resolve(options.confirm ?? true),
  };
  const write = (r: CaptureRecord) => {
    records.push(r);
    if (r.k === 'tx' && r.step === options.abortAt) controller.abort();
  };
  const now = () => t;
  const sleep = (ms: number) => {
    t += ms;
    return Promise.resolve();
  };
  const recorder = new Recorder(transport, write, now);
  const runner = new Runner(
    { transport, io, write, now, sleep, signal: controller.signal },
    recorder,
    UNIT,
  );
  return { runner, records, state, transport };
}

const ends = (records: CaptureRecord[]) =>
  Object.fromEntries(
    records
      .filter((r): r is StepRecord => r.k === 'step' && r.phase === 'end')
      .map((r) => [r.id, r.result]),
  );

describe('the guided script', () => {
  it('has unique step ids and a question for every step', () => {
    const ids = AXE_FX_III_USB.steps.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const step of AXE_FX_III_USB.steps) expect(step.why.length).toBeGreaterThan(10);
  });

  it('runs every step against a unit that answers, and puts every change back', async () => {
    const { runner, records, state } = harness();
    expect(await runner.run(AXE_FX_III_USB, { quietMs: 3000 })).toBe('done');
    const results = ends(records);
    expect(results['preset-name']).toBe('done');
    expect(results.firmware).toBe('no reply');
    expect(results['write-scene']).toBe('done');
    expect(results['write-bypass']).toBe('done');
    expect(results['write-preset']).toBe('done');
    expect(Object.keys(results)).toHaveLength(AXE_FX_III_USB.steps.length);
    expect(state).toMatchObject({ preset: 7, scene: 1, tempo: 120 });
    expect([...state.bypass.values()].every((b) => !b)).toBe(true);
  });

  it('stays quiet before the first request', async () => {
    const { runner, records } = harness();
    await runner.run(AXE_FX_III_USB, { quietMs: 3000 });
    const firstTx = records.find((r) => r.k === 'tx');
    expect(firstTx?.t).toBeGreaterThanOrEqual(3000);
  });

  it('attributes replies to the step that asked', async () => {
    const { runner, records } = harness();
    await runner.run(AXE_FX_III_USB, { quietMs: 0 });
    const rx = records.filter((r): r is RxRecord => r.k === 'rx' && r.step === 'scene-names');
    expect(rx.map((r) => r.text)).toEqual(
      Array.from({ length: 8 }, (_, i) => `scene ${String(i + 1)} name "Scene ${String(i + 1)}"`),
    );
  });

  it('skips the writes when they are not confirmed', async () => {
    const { runner, records, transport } = harness({ confirm: false });
    await runner.run(AXE_FX_III_USB, { quietMs: 0 });
    expect(ends(records)['write-scene']).toBe('skipped: writes not confirmed');
    expect(transport.sent.some((b) => b[0] === 0xc0)).toBe(false);
  });

  it('stops on q and records the step it stopped in', async () => {
    const { runner, records } = harness({ answers: ['quit'] });
    expect(await runner.run(AXE_FX_III_USB, { quietMs: 0 })).toBe('stopped');
    expect(ends(records)['front-preset']).toBe('stopped');
  });

  it('restores a write that Ctrl+C interrupts', async () => {
    const { runner, state } = harness({ abortAt: 'write-scene' });
    expect(await runner.run(AXE_FX_III_USB, { quietMs: 0 })).toBe('interrupted');
    expect(state.scene).toBe(1);
  });

  it('summarizes replies and what the unit sent on its own', async () => {
    // The person changes something on the unit while the manual step waits.
    const beat = Uint8Array.of(0xf0, 0x00, 0x01, 0x74, 0x10, 0x10, 0xf7);
    const h = harness({
      onAsk: () => {
        h.transport.receive(beat);
      },
    });
    const { runner, records } = h;
    const script: Script = {
      id: 't',
      title: 't',
      steps: [
        { kind: 'manual', id: 'm', title: 'm', why: 'pushed when changed on the unit?', text: [] },
      ],
    };
    await runner.run(script, { quietMs: 0 });
    const s = summarize(records);
    expect(s.unprompted).toEqual([{ step: 'm', text: 'tempo beat', count: 1 }]);
  });
});

describe('bypassCandidate', () => {
  it('picks an engaged time-based block only', () => {
    const b = (block: number, bypassed = false) => ({ block, bypassed, channel: 0, channels: 4 });
    expect(bypassCandidate([b(58), b(102), b(70, true), b(66)])).toBe(66);
    expect(bypassCandidate([b(58), b(102)])).toBeUndefined();
  });
});
