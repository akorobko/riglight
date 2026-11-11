// Conformance with the real unit (the M2 gate): every capture in fixtures/captures is replayed
// against the simulator.
//
// - Every message the tools sent goes to a simulated unit in the state the capture shows at
//   that moment (stateFromCapture); its answer must be the recorded one, byte for byte, and it
//   must stay silent where the unit was (a write with no echo, a query with no answer).
// - Where the capture shows the unit sending nothing over USB (idle, front-panel changes, the
//   listen captures with Send MIDI PC and Send Realtime SysEx on), the simulator, making the same
//   kind of changes, sends nothing over USB either.
// - With Axe-Edit connected, the simulator's traffic on our input starts like the capture's
//   (`64`, the firmware reply, `47`, then `01`) at about the same rate.
//
// When a new capture disagrees, the simulator is wrong (or the capture shows something new):
// fix packages/simulator and docs/protocol/axe-fx-sysex.md, not this test (AGENTS.md).

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createLoopback, decodeMessage, FakeClock, hex } from '@riglight/midi';
import { describe, expect, it } from 'vitest';
import {
  EDITOR_FUNCTIONS,
  fnOf,
  loopbackLink,
  readCapture,
  Simulator,
  SimUnit,
  stateFromCapture,
  type Capture,
  type CapturedMessage,
  type CaptureStep,
} from '../src/index.ts';

const CAPTURES_DIR = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'captures');
const captures = readdirSync(CAPTURES_DIR)
  .filter((f) => f.endsWith('.jsonl'))
  .sort()
  .map((f) => readCapture(join(CAPTURES_DIR, f)));

/** Received messages that are the unit talking to the editor, not to us. */
const isEditorTraffic = (m: CapturedMessage, capture: Capture): boolean => {
  const fn = fnOf(m.bytes);
  if (fn === undefined) return false;
  if (EDITOR_FUNCTIONS.has(fn)) return true;
  // The firmware reply the editor asked for when it connected.
  const step = capture.steps.find((s) => s.id === m.step);
  return fn === 0x08 && step?.id === 'editor-open';
};

/** What the unit sent in a window that was meant for us. */
const ours = (capture: Capture, ms: readonly CapturedMessage[]) =>
  ms.filter((m) => !isEditorTraffic(m, capture)).map((m) => m.raw);

it('reads every capture in fixtures/captures', () => {
  expect(captures.map((c) => c.file)).toEqual(
    readdirSync(CAPTURES_DIR)
      .filter((f) => f.endsWith('.jsonl'))
      .sort(),
  );
  expect(captures.length).toBeGreaterThanOrEqual(2);
});

describe.each(captures.map((c) => [c.file, c] as const))('%s', (_file, capture) => {
  const exchanges = capture.exchanges;

  it
    .runIf(exchanges.length > 0)
    .each(
      exchanges.map(
        (ex) => [`${ex.tx.step ?? '-'} line ${String(ex.tx.line)}: ${ex.tx.raw}`, ex] as const,
      ),
    )('%s answers as recorded', (_name, ex) => {
    const unit = new SimUnit(stateFromCapture(capture, ex.tx.t));
    const { out } = unit.receive(ex.tx.bytes, ex.tx.t);
    expect(out.filter((e) => e.jack === 'usb').map((e) => hex(e.bytes))).toEqual(
      ours(capture, ex.window),
    );
  });

  // A `listen` capture has no steps: the whole recording is one quiet period.
  const steps: readonly CaptureStep[] =
    capture.steps.length > 0
      ? capture.steps
      : [
          {
            id: `${String(capture.meta.command)} (whole capture)`,
            kind: 'listen',
            begin: 0,
            end: capture.messages.at(-1)?.t ?? 0,
            result: undefined,
          },
        ];
  const quiet = steps.filter(
    (s) => !exchanges.some((ex) => ex.tx.step === s.id) && !s.id.startsWith('editor'),
  );

  it.runIf(quiet.length > 0).each(quiet.map((s) => [s.id, s] as const))(
    '%s: nothing arrives over USB, in the capture and from the simulator',
    (_id, step) => {
      const recorded = capture.messages.filter(
        (m) => m.dir === 'rx' && m.t >= step.begin && m.t <= step.end,
      );
      expect(ours(capture, recorded)).toEqual([]);

      // The same kind of moment on the simulator: front-panel changes, the tuner, with every
      // 5-pin option on and a MIDI interface wired, for as long as the step took.
      const clock = new FakeClock();
      const loop = createLoopback({ clock, latencyMs: 0 });
      const state = stateFromCapture(capture, step.begin);
      state.settings.sendMidiPc = true;
      state.settings.sendRealtimeSysex = true;
      const sim = new Simulator(loopbackLink(loop), {
        clock,
        state,
        din: 'MIDI Interface',
        latency: 'none',
      });
      loop.host.open({ output: sim.usbPort, inputs: [sim.usbPort, 'MIDI Interface'] });
      const usb: string[] = [];
      loop.host.onMessage((m) => {
        if (m.port === sim.usbPort) usb.push(hex(m.bytes));
      });
      sim.front.tuner(true);
      sim.front.loadPreset(state.preset + 1);
      sim.front.scene(3);
      sim.front.bypass(state.loaded.blocks[0]?.block ?? 37);
      sim.front.tempo(90);
      sim.front.tap();
      clock.advance(Math.max(1000, Math.min(step.end - step.begin, 60_000)));
      sim.dispose();
      expect(usb).toEqual([]);
    },
  );
});

describe('Axe-Edit sharing the port', () => {
  const withEditor = captures.filter((c) => c.steps.some((s) => s.id === 'editor-open'));

  it.each(withEditor.map((c) => [c.file, c] as const))(
    '%s: the editor traffic starts and runs like the capture',
    (_file, capture) => {
      const open = capture.steps.find((s) => s.id === 'editor-open');
      if (!open) throw new Error('no editor-open step');
      const recorded = capture.messages.filter(
        (m) => m.dir === 'rx' && m.t >= open.begin && m.t <= open.end,
      );
      const recordedFns = [...new Set(recorded.map((m) => fnOf(m.bytes)))];

      const clock = new FakeClock();
      const loop = createLoopback({ clock, latencyMs: 0 });
      const sim = new Simulator(loopbackLink(loop), {
        clock,
        state: stateFromCapture(capture, open.begin),
        latency: 'none',
      });
      loop.host.open({ output: sim.usbPort, inputs: [sim.usbPort] });
      const got: Uint8Array[] = [];
      loop.host.onMessage((m) => got.push(m.bytes));
      sim.editor(true);
      clock.advance(5000);
      sim.dispose();

      expect([...new Set(got.map(fnOf))]).toEqual(recordedFns);
      // The firmware reply the editor gets is the unit's own, byte for byte.
      const fw = (ms: readonly Uint8Array[]) => ms.filter((b) => fnOf(b) === 0x08).map(hex);
      expect(fw(got)).toEqual(fw(recorded.map((m) => m.bytes)));

      // About the same rate as the capture's stream once the editor is connected.
      const close = capture.steps.find((s) => s.id === 'editor-close');
      if (!close) return;
      const stream = capture.messages.filter(
        (m) => m.dir === 'rx' && m.t >= close.begin && m.t <= close.end && fnOf(m.bytes) === 0x01,
      );
      const last = stream.at(-1);
      const first = stream[0];
      if (!first || !last) return;
      const recordedRate = stream.length / ((last.t - first.t) / 1000);
      const simRate = got.filter((b) => fnOf(b) === 0x01).length / 4.7;
      expect(simRate / recordedRate).toBeGreaterThan(0.75);
      expect(simRate / recordedRate).toBeLessThan(1.25);
    },
  );
});

describe('the first capture', () => {
  const capture = captures.find((c) => c.file === 'axe-fx-iii-fw33.01-2026-11-11.jsonl');
  if (!capture) throw new Error('first capture missing');

  it('has the request steps the simulator is checked on, each answered', () => {
    const steps = [...new Set(capture.exchanges.map((ex) => ex.tx.step))];
    expect(steps).toEqual([
      'preset-name',
      'firmware',
      'scene',
      'scene-names',
      'status-dump',
      'block-queries',
      'tempo',
      'looper',
      'stored-preset-names',
      'after-front',
      'editor-open-query',
    ]);
    expect(capture.exchanges.every((ex) => ex.reply !== undefined)).toBe(true);
  });

  it('seeds the state the capture shows, including front-panel changes made between replies', () => {
    const start = stateFromCapture(capture, 0);
    expect(start.preset).toBe(1);
    expect(start.loaded.name).toBe('Twd Champ* -CX2');
    expect(start.scene).toBe(1);
    expect(start.loaded.blocks).toHaveLength(21);
    expect(start.loaded.tempo).toBe(120);
    const after = capture.steps.find((s) => s.id === 'after-front');
    if (!after) throw new Error('no after-front step');
    const later = stateFromCapture(capture, after.begin);
    expect(later.scene).toBe(0);
    expect(later.loaded.tempo).toBe(189);
  });

  it('decodes every reply the simulator gives in the capture', () => {
    for (const ex of capture.exchanges) {
      const unit = new SimUnit(stateFromCapture(capture, ex.tx.t));
      for (const e of unit.receive(ex.tx.bytes).out) {
        expect(decodeMessage(e.bytes)?.kind).not.toBe('unknown');
      }
    }
  });
});
