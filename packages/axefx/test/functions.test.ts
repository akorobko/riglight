import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodeMessage, encodeMessage, hex, MODEL } from '@riglight/midi';
import { T } from '@riglight/model';
import { capturedMessages, captureFiles } from '../../midi/test/captures.ts';
import {
  answers,
  confirmRequestFor,
  encodeCommand,
  encodeRequest,
  isRequest,
  parseOutgoing,
  updatesFor,
  type Command,
  type Request,
} from '../src/index.ts';

const id14 = fc.integer({ min: 0, max: 0x3fff });
const request: fc.Arbitrary<Request> = fc.oneof(
  fc.constant({ type: 'firmware' as const }),
  fc.constant({ type: 'preset' as const }),
  fc.record({
    type: fc.constant('storedPresetName' as const),
    preset: fc.integer({ min: 0, max: 1023 }),
  }),
  fc.constant({ type: 'scene' as const }),
  fc.record({ type: fc.constant('sceneName' as const), scene: fc.integer({ min: 0, max: 7 }) }),
  fc.constant({ type: 'currentSceneName' as const }),
  fc.constant({ type: 'status' as const }),
  fc.record({ type: fc.constant('bypass' as const), block: id14 }),
  fc.record({ type: fc.constant('channel' as const), block: id14 }),
  fc.constant({ type: 'tempo' as const }),
  fc.constant({ type: 'looper' as const }),
);
const command: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ type: fc.constant('setScene' as const), scene: fc.integer({ min: 0, max: 7 }) }),
  fc.record({ type: fc.constant('setBypass' as const), block: id14, bypassed: fc.boolean() }),
  fc.record({
    type: fc.constant('setChannel' as const),
    block: id14,
    channel: fc.integer({ min: 0, max: 3 }),
  }),
  fc.record({ type: fc.constant('setTempo' as const), bpm: fc.integer({ min: 24, max: 250 }) }),
  fc.record({
    type: fc.constant('selectPreset' as const),
    preset: fc.integer({ min: 0, max: 1023 }),
    midiChannel: fc.integer({ min: 0, max: 15 }),
  }),
  fc.constant({ type: 'tapTempo' as const }),
  fc.record({ type: fc.constant('setTuner' as const), on: fc.boolean() }),
  fc.record({
    type: fc.constant('looperPress' as const),
    button: fc.constantFrom('record', 'play', 'undo', 'once', 'reverse', 'halfSpeed' as const),
  }),
);

describe('function table', () => {
  it('parses back every request and command it encodes', () => {
    fc.assert(
      fc.property(request, (r) => {
        const parsed = parseOutgoing(encodeRequest(r, MODEL.axeFx3));
        expect(parsed).toEqual(r);
        expect(parsed && isRequest(parsed)).toBe(true);
      }),
    );
    fc.assert(
      fc.property(command, (c) => {
        const parsed = parseOutgoing(encodeCommand(c, MODEL.axeFx3));
        expect(parsed).toEqual(c);
        expect(parsed && isRequest(parsed)).toBe(false);
      }),
    );
  });

  it('matches replies to the request that asked for them', () => {
    const name = (preset: number) => ({ kind: 'presetName' as const, preset, name: 'X' });
    expect(answers({ type: 'preset' }, name(5))).toBe(true);
    expect(answers({ type: 'storedPresetName', preset: 5 }, name(5))).toBe(true);
    expect(answers({ type: 'storedPresetName', preset: 5 }, name(6))).toBe(false);
    expect(
      answers({ type: 'sceneName', scene: 2 }, { kind: 'sceneName', scene: 3, name: '' }),
    ).toBe(false);
    expect(
      answers({ type: 'bypass', block: 58 }, { kind: 'bypass', block: 59, bypassed: true }),
    ).toBe(false);
    expect(answers({ type: 'bypass', block: 58 }, { kind: 'channel', block: 58, channel: 1 })).toBe(
      false,
    );
    expect(answers({ type: 'scene' }, { kind: 'tempoBeat' })).toBe(false);
  });

  it('answers every request with what the unit encodes for it', () => {
    fc.assert(
      fc.property(request, (r) => {
        const reply = {
          firmware: { kind: 'firmware', major: 33, minor: 1, build: '', unknown: [0, 0, 0, 0, 0] },
          preset: { kind: 'presetName', preset: 3, name: 'A' },
          storedPresetName: { kind: 'presetName', preset: 'preset' in r ? r.preset : 0, name: 'A' },
          scene: { kind: 'scene', scene: 1 },
          sceneName: { kind: 'sceneName', scene: 'scene' in r ? r.scene : 0, name: 'A' },
          currentSceneName: { kind: 'sceneName', scene: 4, name: 'A' },
          status: { kind: 'status', blocks: [] },
          bypass: { kind: 'bypass', block: 'block' in r ? r.block : 0, bypassed: true },
          channel: { kind: 'channel', block: 'block' in r ? r.block : 0, channel: 2 },
          tempo: { kind: 'tempo', bpm: 120 },
          looper: {
            kind: 'looper',
            state: {
              record: true,
              play: false,
              overdub: false,
              once: false,
              reverse: false,
              halfSpeed: false,
            },
          },
        } as const;
        const m = decodeMessage(encodeMessage(reply[r.type]));
        expect(m && answers(r, m)).toBe(true);
      }),
    );
  });

  it('turns replies into store updates', () => {
    expect(updatesFor({ type: 'preset' }, { kind: 'presetName', preset: 1, name: 'Twd' })).toEqual([
      { target: T.presetNumber, value: 1 },
      { target: T.presetName, value: 'Twd' },
      { target: T.storedPresetName(1), value: 'Twd' },
    ]);
    expect(
      updatesFor(
        { type: 'storedPresetName', preset: 9 },
        { kind: 'presetName', preset: 9, name: 'N' },
      ),
    ).toEqual([{ target: T.storedPresetName(9), value: 'N' }]);
    expect(
      updatesFor(
        { type: 'firmware' },
        { kind: 'firmware', major: 33, minor: 1, build: '', unknown: [] },
      ),
    ).toEqual([{ target: T.firmware, value: '33.01' }]);
    expect(
      updatesFor(
        { type: 'status' },
        { kind: 'status', blocks: [{ block: 58, bypassed: false, channel: 1, channels: 4 }] },
      ),
    ).toEqual([
      { target: T.bypassed(58), value: false },
      { target: T.channel(58), value: 1 },
      { target: T.channels(58), value: 4 },
    ]);
  });

  it('confirms writes with the matching query', () => {
    expect(confirmRequestFor(T.scene)).toEqual({ type: 'scene' });
    expect(confirmRequestFor(T.bypassed(58))).toEqual({ type: 'bypass', block: 58 });
    expect(confirmRequestFor(T.channel(58))).toEqual({ type: 'channel', block: 58 });
    expect(confirmRequestFor(T.presetNumber)).toEqual({ type: 'preset' });
    expect(confirmRequestFor(T.channels(58))).toBeUndefined();
    expect(confirmRequestFor(T.looper)).toBeUndefined();
  });
});

describe.each(captureFiles())('capture %s', (file) => {
  it('parses every message sent and encodes it back to the same bytes', () => {
    for (const { raw, bytes, line } of capturedMessages(file).filter((m) => m.dir === 'tx')) {
      const parsed = parseOutgoing(bytes);
      expect(parsed, `line ${String(line)}: ${raw}`).toBeDefined();
      if (!parsed) continue;
      const again = isRequest(parsed)
        ? encodeRequest(parsed, bytes[4] ?? 0)
        : encodeCommand(parsed, bytes[4] ?? 0);
      expect(hex(again), `line ${String(line)}`).toBe(raw);
    }
  });

  it('finds the answer to every request, and drops what the editor was sent', () => {
    // Each query was answered before the next went out (spec, section 1). Replies with no request
    // of ours in flight are the editor's (step editor-open): the stale-reply filter drops them.
    let inFlight: Request | undefined;
    let requests = 0;
    let answered = 0;
    const dropped: string[] = [];
    for (const { bytes, dir } of capturedMessages(file)) {
      const m = dir === 'rx' ? decodeMessage(bytes) : undefined;
      if (dir === 'tx') {
        const parsed = parseOutgoing(bytes);
        inFlight = parsed && isRequest(parsed) ? parsed : undefined;
        if (inFlight) requests++;
      } else if (m && inFlight && answers(inFlight, m)) {
        answered++;
        inFlight = undefined;
      } else if (m) {
        dropped.push(m.kind === 'unknown' ? `unknown ${m.fn.toString(16)}` : m.kind);
      }
    }
    expect(answered).toBe(requests);
    expect(dropped.every((d) => d === 'firmware' || d.startsWith('unknown'))).toBe(true);
  });
});
