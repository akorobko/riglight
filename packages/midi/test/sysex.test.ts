import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkedData,
  checksum,
  decodeFrame,
  encodeFrame,
  from14,
  fromHex,
  hex,
  MODEL,
  to14,
} from '../src/index.ts';

const byte7 = fc.integer({ min: 0, max: 0x7f });

describe('checksum', () => {
  it('is the XOR of the bytes masked to 7 bits', () => {
    // Query the current preset name: F0 00 01 74 10 0D 7F 7F cs F7.
    expect(checksum(fromHex('F0 00 01 74 10 0D 7F 7F'))).toBe(0x18);
    expect(checksum(fromHex('F0 00 01 74 10 13'))).toBe(0x06);
  });
});

describe('encodeFrame', () => {
  it('frames a request with the manufacturer ID, model, function and checksum', () => {
    expect(hex(encodeFrame(MODEL.axeFx3, 0x0d, [0x7f, 0x7f]))).toBe(
      'F0 00 01 74 10 0D 7F 7F 18 F7',
    );
    expect(hex(encodeFrame(MODEL.axeFx3, 0x13))).toBe('F0 00 01 74 10 13 06 F7');
  });

  it('refuses bytes that are not 7-bit', () => {
    expect(() => encodeFrame(MODEL.axeFx3, 0x0c, [0x80])).toThrow(RangeError);
    expect(() => encodeFrame(0x80, 0x0c)).toThrow(RangeError);
  });
});

describe('decodeFrame', () => {
  it('round-trips any model, function and data', () => {
    fc.assert(
      fc.property(byte7, byte7, fc.array(byte7, { maxLength: 64 }), (model, fn, data) => {
        const frame = decodeFrame(encodeFrame(model, fn, data));
        expect(frame?.model).toBe(model);
        expect(frame?.fn).toBe(fn);
        const checked = frame && checkedData(frame);
        expect(checked?.ok).toBe(true);
        expect([...(checked?.data ?? [])]).toEqual(data);
      }),
    );
  });

  it('flags a corrupted checksum', () => {
    const bytes = encodeFrame(MODEL.axeFx3, 0x0c, [2]);
    bytes[bytes.length - 2] = (bytes[bytes.length - 2] ?? 0) ^ 0x01;
    const frame = decodeFrame(bytes);
    expect(frame && checkedData(frame)?.ok).toBe(false);
  });

  it('ignores other MIDI and other manufacturers', () => {
    expect(decodeFrame(fromHex('C0 05'))).toBeUndefined();
    expect(decodeFrame(fromHex('F0 7E 7F 06 01 F7'))).toBeUndefined();
    expect(decodeFrame(fromHex('F0 00 01 74 10'))).toBeUndefined();
    expect(decodeFrame(fromHex('F0 00 01 74 10 0C 80 00 F7'))).toBeUndefined();
  });

  it('keeps push messages without a checksum', () => {
    const frame = decodeFrame(fromHex('F0 00 01 74 10 10 F7'));
    expect(frame?.fn).toBe(0x10);
    expect(frame?.payload.length).toBe(0);
    expect(frame && checkedData(frame)).toBeUndefined();
  });
});

describe('14-bit values', () => {
  it('are two 7-bit bytes, least significant first', () => {
    expect(to14(0)).toEqual([0, 0]);
    expect(to14(127)).toEqual([127, 0]);
    expect(to14(128)).toEqual([0, 1]);
    expect(to14(1023)).toEqual([127, 7]);
    expect(() => to14(16384)).toThrow(RangeError);
    expect(() => to14(-1)).toThrow(RangeError);
  });

  it('round-trip', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0x3fff }), (n) => {
        const [lo, hi] = to14(n);
        expect(from14(lo, hi)).toBe(n);
      }),
    );
  });
});

describe('hex', () => {
  it('round-trips', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 40 }), (bytes) => {
        expect([...fromHex(hex(bytes))]).toEqual([...bytes]);
      }),
    );
  });
});
