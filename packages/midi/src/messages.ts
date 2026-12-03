// The Axe-Fx III third-party functions (docs/protocol/axe-fx-sysex.md, section 2): request
// builders and a decoder for what the unit sends. Everything here comes from the vendor
// document (revision 1.4, firmware 1.13 or later) until a capture confirms it; the spec
// records which rows were seen.

import {
  checkedData,
  decodeFrame,
  encodeFrame,
  from14,
  MANUFACTURER_ID,
  MODEL,
  SYSEX_END,
  SYSEX_START,
  to14,
  type Frame,
} from './sysex.ts';

/** Function bytes. */
export const FN = {
  /** Not in the vendor document; seen in the first capture (docs/protocol, section 3). */
  firmware: 0x08,
  bypass: 0x0a,
  channel: 0x0b,
  scene: 0x0c,
  presetName: 0x0d,
  sceneName: 0x0e,
  looper: 0x0f,
  tempoTap: 0x10,
  tuner: 0x11,
  status: 0x13,
  tempo: 0x14,
} as const;

/** The data value that turns a set into a query. */
export const QUERY = 0x7f;

/** Looper "buttons" for {@link looperPress}. */
export const LOOPER_BUTTON = {
  record: 0,
  play: 1,
  undo: 2,
  once: 3,
  reverse: 4,
  halfSpeed: 5,
} as const;

export type LooperButton = keyof typeof LOOPER_BUTTON;

/** Names are 32 characters, padded. */
export const NAME_LENGTH = 32;

/** Builds requests for one model (the Axe-Fx III unless told otherwise). */
export function requests(model: number = MODEL.axeFx3) {
  const f = (fn: number, data: readonly number[] = []) => encodeFrame(model, fn, data);
  return {
    queryFirmware: () => f(FN.firmware),
    queryBypass: (block: number) => f(FN.bypass, [...to14(block), QUERY]),
    setBypass: (block: number, bypassed: boolean) =>
      f(FN.bypass, [...to14(block), bypassed ? 1 : 0]),
    queryChannel: (block: number) => f(FN.channel, [...to14(block), QUERY]),
    /** Channel 0 to 3 (A to D). */
    setChannel: (block: number, channel: number) => f(FN.channel, [...to14(block), channel]),
    queryScene: () => f(FN.scene, [QUERY]),
    /** Scene 0 to 7. */
    setScene: (scene: number) => f(FN.scene, [scene]),
    /** The current preset's name, or a stored preset's by number. */
    queryPresetName: (preset?: number) =>
      f(FN.presetName, preset === undefined ? [QUERY, QUERY] : to14(preset)),
    /** The current scene's name, or another scene's (0 to 7). */
    querySceneName: (scene?: number) => f(FN.sceneName, [scene ?? QUERY]),
    queryLooper: () => f(FN.looper, [QUERY]),
    looperPress: (button: LooperButton) => f(FN.looper, [LOOPER_BUTTON[button]]),
    tapTempo: () => f(FN.tempoTap),
    setTuner: (on: boolean) => f(FN.tuner, [on ? 1 : 0]),
    queryStatus: () => f(FN.status),
    queryTempo: () => f(FN.tempo, [QUERY, QUERY]),
    setTempo: (bpm: number) => f(FN.tempo, to14(bpm)),
  };
}

export type Requests = ReturnType<typeof requests>;

/**
 * Preset select with standard MIDI: bank select (CC 0) then program change, on a MIDI channel
 * 0 to 15. Presets are numbered from 0, 128 per bank.
 */
export function presetSelect(preset: number, midiChannel = 0): Uint8Array {
  const [program, bank] = to14(preset);
  if (!Number.isInteger(midiChannel) || midiChannel < 0 || midiChannel > 15) {
    throw new RangeError(`MIDI channel must be 0 to 15, got ${String(midiChannel)}`);
  }
  return Uint8Array.of(0xb0 | midiChannel, 0x00, bank, 0xc0 | midiChannel, program);
}

function data7(name: string, v: number): number {
  if (!Number.isInteger(v) || v < 0 || v > 127) {
    throw new RangeError(`${name} must be 0 to 127, got ${String(v)}`);
  }
  return v;
}

function channel16(midiChannel: number): number {
  if (!Number.isInteger(midiChannel) || midiChannel < 0 || midiChannel > 15) {
    throw new RangeError(`MIDI channel must be 0 to 15, got ${String(midiChannel)}`);
  }
  return midiChannel;
}

/** A program change, program 0 to 127, on a MIDI channel 0 to 15 (the MIDI message key). */
export function programChange(program: number, midiChannel = 0): Uint8Array {
  return Uint8Array.of(0xc0 | channel16(midiChannel), data7('Program', program));
}

/** A control change, controller and value 0 to 127, on a MIDI channel 0 to 15. */
export function controlChange(controller: number, value: number, midiChannel = 0): Uint8Array {
  return Uint8Array.of(
    0xb0 | channel16(midiChannel),
    data7('Controller', controller),
    data7('Value', value),
  );
}

/**
 * Splits a byte stream into single MIDI messages: a SysEx message from F0 through F7, a channel
 * message with its one or two data bytes. The native MIDI library sends one message per call
 * and drops a longer non-SysEx buffer on macOS and Windows (RtMidi: "not sysex but > 3 bytes"),
 * so preset select, a bank select CC and a program change, has to go out as two sends.
 */
export function splitMessages(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < bytes.length) {
    const status = bytes[i] ?? 0;
    let end: number;
    if (status === 0xf0) {
      const f7 = bytes.indexOf(0xf7, i);
      end = f7 < 0 ? bytes.length : f7 + 1;
    } else if (status >= 0x80 && status < 0xf0) {
      const kind = status & 0xf0;
      end = Math.min(bytes.length, i + (kind === 0xc0 || kind === 0xd0 ? 2 : 3));
    } else {
      end = i + 1;
    }
    out.push(bytes.slice(i, end));
    i = end;
  }
  return out;
}

/** One block's entry in a status dump. */
export interface BlockStatus {
  readonly block: number;
  readonly bypassed: boolean;
  /** Current channel, 0 = A. */
  readonly channel: number;
  /** How many channels the block has. */
  readonly channels: number;
}

/** Looper state bits. */
export interface LooperState {
  readonly record: boolean;
  readonly play: boolean;
  readonly overdub: boolean;
  readonly once: boolean;
  readonly reverse: boolean;
  readonly halfSpeed: boolean;
}

export type Message =
  | { readonly kind: 'bypass'; readonly block: number; readonly bypassed: boolean }
  | { readonly kind: 'channel'; readonly block: number; readonly channel: number }
  | { readonly kind: 'scene'; readonly scene: number }
  | { readonly kind: 'presetName'; readonly preset: number; readonly name: string }
  | { readonly kind: 'sceneName'; readonly scene: number; readonly name: string }
  | { readonly kind: 'looper'; readonly state: LooperState }
  | { readonly kind: 'tempo'; readonly bpm: number }
  /**
   * Firmware version (function 08): major and minor, then five bytes not yet understood, then
   * the build date as text ("Oct 31 2026 05:57:22").
   */
  | {
      readonly kind: 'firmware';
      readonly major: number;
      readonly minor: number;
      readonly build: string;
      readonly unknown: readonly number[];
    }
  | { readonly kind: 'status'; readonly blocks: readonly BlockStatus[] }
  /** Push data, 5-pin MIDI Out only: sent on each tempo downbeat. */
  | { readonly kind: 'tempoBeat' }
  /** Push data, 5-pin MIDI Out only: note 0 to 11 (0 = C), string 0 to 5 (0 = low E), cents. */
  | {
      readonly kind: 'tuner';
      readonly note: number;
      readonly string: number;
      readonly cents: number;
    }
  /** A Fractal message this decoder doesn't know, or one with an unexpected length. */
  | { readonly kind: 'unknown'; readonly fn: number; readonly payload: Uint8Array }
  /** A message whose checksum is wrong. */
  | { readonly kind: 'badChecksum'; readonly fn: number; readonly payload: Uint8Array };

/** Note names for the tuner's note number. */
export const NOTE_NAMES: readonly string[] = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];

/** A 32-character name as text: ASCII, trailing spaces and NULs removed. */
export function decodeName(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes)
    .replace(/[\0 ]+$/, '')
    .replace(/[^\x20-\x7e]/g, '?');
}

/**
 * A name as the unit sends it: ASCII, padded with spaces, with a NUL in the last of the 32 bytes
 * (seen in every captured name), so at most 31 characters.
 */
export function encodeName(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < NAME_LENGTH - 1; i++) {
    const code = i < text.length ? text.charCodeAt(i) : 0x20;
    out.push(code >= 0x20 && code <= 0x7e ? code : 0x3f);
  }
  out.push(0);
  return out;
}

/** Text padded with NULs to 32 bytes, as in the firmware reply's build date. */
function encodeText(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < NAME_LENGTH; i++) {
    const code = i < text.length ? text.charCodeAt(i) : 0;
    out.push(code === 0 || (code >= 0x20 && code <= 0x7e) ? code : 0x3f);
  }
  return out;
}

function looperState(bits: number): LooperState {
  return {
    record: (bits & 0x01) !== 0,
    play: (bits & 0x02) !== 0,
    overdub: (bits & 0x04) !== 0,
    once: (bits & 0x08) !== 0,
    reverse: (bits & 0x10) !== 0,
    halfSpeed: (bits & 0x20) !== 0,
  };
}

function decodeStatus(data: Uint8Array): BlockStatus[] | undefined {
  if (data.length % 3 !== 0) return undefined;
  const blocks: BlockStatus[] = [];
  for (let i = 0; i < data.length; i += 3) {
    const dd = data[i + 2] ?? 0;
    blocks.push({
      block: from14(data[i] ?? 0, data[i + 1] ?? 0),
      bypassed: (dd & 0x01) !== 0,
      channel: (dd >> 1) & 0x07,
      channels: (dd >> 4) & 0x07,
    });
  }
  return blocks;
}

/** Decodes one frame (see {@link decodeMessage} for raw bytes). */
export function decodeFrameMessage(frame: Frame): Message {
  const { fn, payload } = frame;
  const unknown: Message = { kind: 'unknown', fn, payload };

  // Push data has no checksum (vendor document, "Push data").
  if (fn === FN.tempoTap && payload.length === 0) return { kind: 'tempoBeat' };
  if (fn === FN.tuner && payload.length === 3) {
    const [note = 0, string = 0, cents = 63] = payload;
    return { kind: 'tuner', note, string, cents: cents - 63 };
  }

  const checked = checkedData(frame);
  if (checked === undefined) return unknown;
  if (!checked.ok) return { kind: 'badChecksum', fn, payload };
  const d = checked.data;
  const at = (i: number) => d[i] ?? 0;

  switch (fn) {
    case FN.bypass:
      return d.length === 3
        ? { kind: 'bypass', block: from14(at(0), at(1)), bypassed: at(2) === 1 }
        : unknown;
    case FN.channel:
      return d.length === 3
        ? { kind: 'channel', block: from14(at(0), at(1)), channel: at(2) }
        : unknown;
    case FN.scene:
      return d.length === 1 ? { kind: 'scene', scene: at(0) } : unknown;
    case FN.presetName:
      return d.length >= 2
        ? { kind: 'presetName', preset: from14(at(0), at(1)), name: decodeName(d.subarray(2)) }
        : unknown;
    case FN.sceneName:
      return d.length >= 1
        ? { kind: 'sceneName', scene: at(0), name: decodeName(d.subarray(1)) }
        : unknown;
    case FN.looper:
      return d.length === 1 ? { kind: 'looper', state: looperState(at(0)) } : unknown;
    case FN.tempo:
      return d.length === 2 ? { kind: 'tempo', bpm: from14(at(0), at(1)) } : unknown;
    case FN.firmware:
      return d.length >= 7
        ? {
            kind: 'firmware',
            major: at(0),
            minor: at(1),
            build: decodeName(d.subarray(7)),
            unknown: [...d.subarray(2, 7)],
          }
        : unknown;
    case FN.status: {
      const blocks = decodeStatus(d);
      return blocks ? { kind: 'status', blocks } : unknown;
    }
    default:
      return unknown;
  }
}

/** Decodes raw bytes; undefined when they are not a Fractal SysEx message. */
export function decodeMessage(bytes: Uint8Array): Message | undefined {
  const frame = decodeFrame(bytes);
  return frame && decodeFrameMessage(frame);
}

/** A frame as raw bytes, payload as given (no checksum added): push data and unknown messages. */
function rawFrame(model: number, fn: number, payload: ArrayLike<number>): Uint8Array {
  return Uint8Array.of(
    SYSEX_START,
    ...MANUFACTURER_ID,
    model,
    fn,
    ...Array.from(payload),
    SYSEX_END,
  );
}

/** The looper state as the bits of function 0F. */
export function looperBits(state: LooperState): number {
  return (
    (state.record ? 0x01 : 0) |
    (state.play ? 0x02 : 0) |
    (state.overdub ? 0x04 : 0) |
    (state.once ? 0x08 : 0) |
    (state.reverse ? 0x10 : 0) |
    (state.halfSpeed ? 0x20 : 0)
  );
}

/**
 * Encodes a message the way the unit sends it: the inverse of {@link decodeMessage}, for the
 * loopback, the simulator and round-trip tests. Unknown and bad-checksum messages come back
 * byte for byte.
 */
export function encodeMessage(m: Message, model: number = MODEL.axeFx3): Uint8Array {
  const f = (fn: number, data: readonly number[]) => encodeFrame(model, fn, data);
  switch (m.kind) {
    case 'bypass':
      return f(FN.bypass, [...to14(m.block), m.bypassed ? 1 : 0]);
    case 'channel':
      return f(FN.channel, [...to14(m.block), m.channel]);
    case 'scene':
      return f(FN.scene, [m.scene]);
    case 'presetName':
      return f(FN.presetName, [...to14(m.preset), ...encodeName(m.name)]);
    case 'sceneName':
      return f(FN.sceneName, [m.scene, ...encodeName(m.name)]);
    case 'looper':
      return f(FN.looper, [looperBits(m.state)]);
    case 'tempo':
      return f(FN.tempo, to14(m.bpm));
    case 'firmware':
      return f(FN.firmware, [m.major, m.minor, ...m.unknown, ...encodeText(m.build)]);
    case 'status':
      return f(
        FN.status,
        m.blocks.flatMap((b) => [
          ...to14(b.block),
          (b.bypassed ? 1 : 0) | ((b.channel & 0x07) << 1) | ((b.channels & 0x07) << 4),
        ]),
      );
    case 'tempoBeat':
      return rawFrame(model, FN.tempoTap, []);
    case 'tuner':
      return rawFrame(model, FN.tuner, [m.note, m.string, m.cents + 63]);
    case 'unknown':
    case 'badChecksum':
      return rawFrame(model, m.fn, m.payload);
  }
}

/** One line of text for a message, for logs and capture summaries. */
export function describeMessage(m: Message): string {
  switch (m.kind) {
    case 'bypass':
      return `bypass block ${String(m.block)} ${m.bypassed ? 'bypassed' : 'engaged'}`;
    case 'channel':
      return `channel block ${String(m.block)} ${'ABCDEFGH'.charAt(m.channel)}`;
    case 'scene':
      return `scene ${String(m.scene + 1)}`;
    case 'presetName':
      return `preset ${String(m.preset)} "${m.name}"`;
    case 'sceneName':
      return `scene ${String(m.scene + 1)} name "${m.name}"`;
    case 'looper': {
      const on = Object.entries(m.state)
        .filter(([, v]) => v)
        .map(([k]) => k);
      return `looper ${on.length > 0 ? on.join(' ') : 'idle'}`;
    }
    case 'tempo':
      return `tempo ${String(m.bpm)} BPM`;
    case 'firmware':
      return `firmware ${String(m.major)}.${String(m.minor).padStart(2, '0')} built ${m.build}`;
    case 'status':
      return `status ${String(m.blocks.length)} blocks`;
    case 'tempoBeat':
      return 'tempo beat';
    case 'tuner':
      return `tuner ${NOTE_NAMES[m.note] ?? '?'} string ${String(m.string + 1)} ${m.cents >= 0 ? '+' : ''}${String(m.cents)} cents`;
    case 'unknown':
      return `unknown function ${m.fn.toString(16).toUpperCase().padStart(2, '0')} (${String(m.payload.length)} bytes)`;
    case 'badChecksum':
      return `bad checksum on function ${m.fn.toString(16).toUpperCase().padStart(2, '0')}`;
  }
}
