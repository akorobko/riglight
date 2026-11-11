import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  splitMessages,
  encodeName,
  decodeMessage,
  describeMessage,
  encodeFrame,
  FN,
  fromHex,
  hex,
  MODEL,
  presetSelect,
  requests,
  to14,
  type Message,
} from '../src/index.ts';

const axe = requests();
const reply = (fn: number, data: readonly number[]) => encodeFrame(MODEL.axeFx3, fn, data);
const ascii = encodeName;

describe('requests', () => {
  it('build the documented messages', () => {
    expect(hex(axe.queryPresetName())).toBe('F0 00 01 74 10 0D 7F 7F 18 F7');
    expect(hex(axe.queryStatus())).toBe('F0 00 01 74 10 13 06 F7');
    expect(hex(axe.queryScene()).slice(0, 20)).toBe('F0 00 01 74 10 0C 7F');
    expect([...axe.setBypass(58, true).subarray(5, 9)]).toEqual([FN.bypass, 58, 0, 1]);
    expect([...axe.queryChannel(200).subarray(5, 9)]).toEqual([FN.channel, 72, 1, 0x7f]);
    expect([...axe.queryPresetName(300).subarray(5, 8)]).toEqual([FN.presetName, 44, 2]);
    expect([...axe.looperPress('halfSpeed').subarray(5, 7)]).toEqual([FN.looper, 5]);
    expect([...axe.setTempo(120).subarray(5, 8)]).toEqual([FN.tempo, 120, 0]);
    expect(axe.tapTempo().length).toBe(8);
  });

  it('use the model byte they were made for', () => {
    expect(requests(MODEL.fm9).queryScene()[4]).toBe(0x12);
  });
});

describe('presetSelect', () => {
  it('sends bank select CC 0, then program change', () => {
    expect(hex(presetSelect(0))).toBe('B0 00 00 C0 00');
    expect(hex(presetSelect(300, 2))).toBe('B2 00 02 C2 2C');
    expect(() => presetSelect(0, 16)).toThrow(RangeError);
  });
});

describe('decodeMessage', () => {
  it('decodes replies', () => {
    expect(decodeMessage(reply(FN.bypass, [58, 0, 1]))).toEqual({
      kind: 'bypass',
      block: 58,
      bypassed: true,
    });
    expect(decodeMessage(reply(FN.channel, [...to14(200), 3]))).toEqual({
      kind: 'channel',
      block: 200,
      channel: 3,
    });
    expect(decodeMessage(reply(FN.scene, [4]))).toEqual({ kind: 'scene', scene: 4 });
    expect(decodeMessage(reply(FN.presetName, [...to14(300), ...ascii('Clean Rhythm')]))).toEqual({
      kind: 'presetName',
      preset: 300,
      name: 'Clean Rhythm',
    });
    expect(decodeMessage(reply(FN.sceneName, [2, ...ascii('Lead')]))).toEqual({
      kind: 'sceneName',
      scene: 2,
      name: 'Lead',
    });
    expect(decodeMessage(reply(FN.tempo, to14(135)))).toEqual({ kind: 'tempo', bpm: 135 });
  });

  it('decodes the firmware reply as captured from firmware 33.01', () => {
    // fixtures/captures/axe-fx-iii-fw33.01-2026-11-11.jsonl, step "firmware".
    const raw =
      'F0 00 01 74 10 08 21 01 10 01 11 00 00 4F 63 74 20 33 31 20 32 30 32 36 20 30 35 3A 35 37 3A 32 32 00 00 00 00 00 00 00 00 00 00 00 00 46 F7';
    const m = decodeMessage(fromHex(raw));
    expect(m).toEqual({
      kind: 'firmware',
      major: 33,
      minor: 1,
      build: 'Oct 31 2026 05:57:22',
      unknown: [0x10, 0x01, 0x11, 0x00, 0x00],
    });
    expect(m && describeMessage(m)).toBe('firmware 33.01 built Oct 31 2026 05:57:22');
    expect(hex(axe.queryFirmware())).toBe('F0 00 01 74 10 08 1D F7');
  });

  it('decodes captured replies: names end in spaces and a NUL', () => {
    const name = decodeMessage(
      fromHex(
        'F0 00 01 74 10 0D 01 00 54 77 64 20 43 68 61 6D 70 2A 20 2D 43 58 32 20 20 20 20 20 20 20 20 20 20 20 20 20 20 20 20 00 27 F7',
      ),
    );
    expect(name).toEqual({ kind: 'presetName', preset: 1, name: 'Twd Champ* -CX2' });
    expect(decodeMessage(fromHex('F0 00 01 74 10 0B 3A 00 01 25 F7'))).toEqual({
      kind: 'channel',
      block: 58,
      channel: 1,
    });
    expect(decodeMessage(fromHex('F0 00 01 74 10 14 3D 01 3D F7'))).toEqual({
      kind: 'tempo',
      bpm: 189,
    });
  });

  it('decodes looper bits', () => {
    const m = decodeMessage(reply(FN.looper, [0b100110]));
    expect(m).toEqual({
      kind: 'looper',
      state: {
        record: false,
        play: true,
        overdub: true,
        once: false,
        reverse: false,
        halfSpeed: true,
      },
    });
  });

  it('decodes a status dump: bypass, channel and channel count per block', () => {
    // Amp 1 (58) engaged on channel C of 4; cab 1 (62) bypassed on A of 4; delay 1 (70) on B of 2.
    const m = decodeMessage(
      reply(FN.status, [58, 0, 0b100_0100, 62, 0, 0b100_0001, 70, 0, 0b010_0010]),
    );
    expect(m).toEqual({
      kind: 'status',
      blocks: [
        { block: 58, bypassed: false, channel: 2, channels: 4 },
        { block: 62, bypassed: true, channel: 0, channels: 4 },
        { block: 70, bypassed: false, channel: 1, channels: 2 },
      ],
    });
  });

  it('decodes push data, which has no checksum', () => {
    expect(decodeMessage(fromHex('F0 00 01 74 10 10 F7'))).toEqual({ kind: 'tempoBeat' });
    expect(decodeMessage(fromHex('F0 00 01 74 10 11 09 05 3D F7'))).toEqual({
      kind: 'tuner',
      note: 9,
      string: 5,
      cents: -2,
    });
  });

  it('reports bad checksums and unknown functions', () => {
    const bad = reply(FN.scene, [1]);
    bad[bad.length - 2] = (bad[bad.length - 2] ?? 0) ^ 0x10;
    expect(decodeMessage(bad)?.kind).toBe('badChecksum');
    expect(decodeMessage(reply(0x64, [0x0d, 0x00]))?.kind).toBe('unknown');
    expect(decodeMessage(reply(FN.status, [58, 0]))?.kind).toBe('unknown');
    expect(decodeMessage(fromHex('90 40 7F'))).toBeUndefined();
  });

  it('decodes what the request builders encode for set commands', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0x3fff }), fc.boolean(), (block, bypassed) => {
        expect(decodeMessage(axe.setBypass(block, bypassed))).toEqual({
          kind: 'bypass',
          block,
          bypassed,
        });
      }),
    );
  });

  it('describes every kind in one line', () => {
    const samples: Message[] = [
      { kind: 'scene', scene: 0 },
      { kind: 'tuner', note: 4, string: 0, cents: 3 },
      { kind: 'unknown', fn: 0x64, payload: new Uint8Array(2) },
    ];
    expect(samples.map(describeMessage)).toEqual([
      'scene 1',
      'tuner E string 1 +3 cents',
      'unknown function 64 (2 bytes)',
    ]);
  });
});

describe('splitMessages', () => {
  it('splits channel messages and keeps SysEx whole', () => {
    const bytes = Uint8Array.of(
      0xb3,
      0x00,
      0x01,
      0xc3,
      0x05,
      0xf0,
      0x01,
      0x02,
      0xf7,
      0x90,
      0x3c,
      0x40,
    );
    expect(splitMessages(bytes).map((m) => [...m])).toEqual([
      [0xb3, 0x00, 0x01],
      [0xc3, 0x05],
      [0xf0, 0x01, 0x02, 0xf7],
      [0x90, 0x3c, 0x40],
    ]);
  });
});
