// The M1 gate (docs/design/05-milestones.md): every message the unit sent in every capture
// decodes, and encodes back to the same bytes. Plus property tests: any message the decoder can
// produce survives encode then decode.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  decodeFrame,
  decodeMessage,
  encodeMessage,
  hex,
  MODEL,
  type BlockStatus,
  type LooperState,
  type Message,
} from '../src/index.ts';
import { capturedMessages, captureFiles } from './captures.ts';

const byte7 = fc.integer({ min: 0, max: 0x7f });
const id14 = fc.integer({ min: 0, max: 0x3fff });
/** Names as the unit can send them: printable ASCII, at most 31 characters, no trailing space. */
const name = fc
  .string({
    maxLength: 31,
    unit: fc.integer({ min: 0x20, max: 0x7e }).map((c) => String.fromCharCode(c)),
  })
  .map((s) => s.replace(/ +$/, ''));
const looperState: fc.Arbitrary<LooperState> = fc.record({
  record: fc.boolean(),
  play: fc.boolean(),
  overdub: fc.boolean(),
  once: fc.boolean(),
  reverse: fc.boolean(),
  halfSpeed: fc.boolean(),
});
const blockStatus: fc.Arbitrary<BlockStatus> = fc.record({
  block: id14,
  bypassed: fc.boolean(),
  channel: fc.integer({ min: 0, max: 7 }),
  channels: fc.integer({ min: 0, max: 7 }),
});

const message: fc.Arbitrary<Message> = fc.oneof(
  fc.record({ kind: fc.constant('bypass' as const), block: id14, bypassed: fc.boolean() }),
  fc.record({ kind: fc.constant('channel' as const), block: id14, channel: byte7 }),
  fc.record({ kind: fc.constant('scene' as const), scene: byte7 }),
  fc.record({ kind: fc.constant('presetName' as const), preset: id14, name }),
  fc.record({ kind: fc.constant('sceneName' as const), scene: byte7, name }),
  fc.record({ kind: fc.constant('looper' as const), state: looperState }),
  fc.record({ kind: fc.constant('tempo' as const), bpm: id14 }),
  fc.record({
    kind: fc.constant('firmware' as const),
    major: byte7,
    minor: byte7,
    build: name.filter((s) => !s.endsWith(' ')),
    unknown: fc.array(byte7, { minLength: 5, maxLength: 5 }),
  }),
  fc.record({
    kind: fc.constant('status' as const),
    blocks: fc.array(blockStatus, { maxLength: 40 }),
  }),
  fc.constant({ kind: 'tempoBeat' as const }),
  fc.record({
    kind: fc.constant('tuner' as const),
    note: fc.integer({ min: 0, max: 11 }),
    string: fc.integer({ min: 0, max: 5 }),
    cents: fc.integer({ min: -63, max: 64 }),
  }),
);

describe('encodeMessage', () => {
  it('is the inverse of decodeMessage for every message kind', () => {
    fc.assert(
      fc.property(message, fc.constantFrom(MODEL.axeFx3, MODEL.fm3, MODEL.fm9), (m, model) => {
        const bytes = encodeMessage(m, model);
        expect(decodeFrame(bytes)?.model).toBe(model);
        expect(decodeMessage(bytes)).toEqual(m);
      }),
    );
  });

  it('gives back unknown and bad-checksum frames byte for byte', () => {
    fc.assert(
      fc.property(byte7, fc.array(byte7, { maxLength: 80 }), (fn, data) => {
        const bytes = Uint8Array.of(0xf0, 0x00, 0x01, 0x74, 0x10, fn, ...data, 0xf7);
        const m = decodeMessage(bytes);
        expect(m).toBeDefined();
        if (m?.kind === 'unknown' || m?.kind === 'badChecksum') {
          expect(hex(encodeMessage(m))).toBe(hex(bytes));
        }
      }),
    );
  });
});

describe.each(captureFiles())('capture %s', (file) => {
  const received = capturedMessages(file).filter((m) => m.dir === 'rx');

  it('decodes every received message and encodes it back to the same bytes', () => {
    for (const { raw, bytes, line } of received) {
      const frame = decodeFrame(bytes);
      const m = decodeMessage(bytes);
      expect(m, `line ${String(line)}`).toBeDefined();
      if (!m || !frame) continue;
      expect(m.kind, `line ${String(line)}: ${raw}`).not.toBe('badChecksum');
      expect(hex(encodeMessage(m, frame.model)), `line ${String(line)}`).toBe(raw);
    }
  });

  it('decodes every reply Riglight asks for into a known kind', () => {
    // Function 01 and the editor's 47 and 64 are other clients' traffic (spec, section 3).
    const ours = received.filter((m) => ![0x01, 0x47, 0x64].includes(m.bytes[5] ?? -1));
    for (const { raw, bytes, line } of ours) {
      expect(decodeMessage(bytes)?.kind, `line ${String(line)}: ${raw}`).not.toBe('unknown');
    }
  });
});
