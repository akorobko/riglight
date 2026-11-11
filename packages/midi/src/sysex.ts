// SysEx framing for Fractal Audio units (docs/protocol/axe-fx-sysex.md, section 1):
//
//   F0 00 01 74 <model> <function> <data...> <checksum> F7
//
// The checksum is the XOR of every byte from F0 up to the last data byte, masked to 7 bits.
// Push messages (tempo beat, tuner) carry no checksum, so framing keeps the bytes after the
// function as they are and leaves the checksum to the message decoders (messages.ts).

export const SYSEX_START = 0xf0;
export const SYSEX_END = 0xf7;

/** Fractal Audio's three-byte manufacturer ID. */
export const MANUFACTURER_ID: readonly number[] = [0x00, 0x01, 0x74];

/** Model bytes. Only the Axe-Fx III's is in the vendor document; FM3 and FM9 are inferred. */
export const MODEL = {
  axeFx3: 0x10,
  fm3: 0x11,
  fm9: 0x12,
} as const;

export type ModelId = (typeof MODEL)[keyof typeof MODEL];

/** Bytes before the function byte: F0, the manufacturer ID and the model. */
const HEADER_LENGTH = 1 + MANUFACTURER_ID.length + 1;

/** A Fractal SysEx message split into its parts. */
export interface Frame {
  readonly model: number;
  readonly fn: number;
  /** Everything between the function byte and F7: data, then the checksum if there is one. */
  readonly payload: Uint8Array;
}

/** XOR of the bytes, masked to 7 bits. */
export function checksum(bytes: ArrayLike<number>, end = bytes.length): number {
  let x = 0;
  for (let i = 0; i < end; i++) x ^= bytes[i] ?? 0;
  return x & 0x7f;
}

function assertDataByte(value: number, what: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0x7f) {
    throw new RangeError(`${what} must be a 7-bit value (0 to 127), got ${String(value)}`);
  }
}

/** Builds a complete message with its checksum. */
export function encodeFrame(model: number, fn: number, data: readonly number[] = []): Uint8Array {
  assertDataByte(model, 'model');
  assertDataByte(fn, 'function');
  data.forEach((b, i) => {
    assertDataByte(b, `data byte ${String(i)}`);
  });
  const out = new Uint8Array(HEADER_LENGTH + 1 + data.length + 2);
  out.set([SYSEX_START, ...MANUFACTURER_ID, model, fn, ...data]);
  const end = out.length - 2;
  out[end] = checksum(out, end);
  out[end + 1] = SYSEX_END;
  return out;
}

/**
 * Splits a Fractal SysEx message into model, function and payload. Returns undefined for
 * anything else: other MIDI messages, other manufacturers, truncated or malformed SysEx.
 */
export function decodeFrame(bytes: Uint8Array): Frame | undefined {
  if (bytes.length < HEADER_LENGTH + 2) return undefined;
  if (bytes[0] !== SYSEX_START || bytes[bytes.length - 1] !== SYSEX_END) return undefined;
  for (let i = 0; i < MANUFACTURER_ID.length; i++) {
    if (bytes[1 + i] !== MANUFACTURER_ID[i]) return undefined;
  }
  for (let i = 1; i < bytes.length - 1; i++) {
    if ((bytes[i] ?? 0) > 0x7f) return undefined;
  }
  const model = bytes[HEADER_LENGTH - 1] ?? 0;
  const fn = bytes[HEADER_LENGTH] ?? 0;
  return { model, fn, payload: bytes.slice(HEADER_LENGTH + 1, bytes.length - 1) };
}

/**
 * The data of a frame whose last payload byte is a checksum, and whether that checksum is
 * right. Undefined when the payload is empty (no checksum to check).
 */
export function checkedData(frame: Frame): { data: Uint8Array; ok: boolean } | undefined {
  const { payload } = frame;
  if (payload.length === 0) return undefined;
  const data = payload.subarray(0, payload.length - 1);
  const sum = checksum([SYSEX_START, ...MANUFACTURER_ID, frame.model, frame.fn, ...data]);
  return { data, ok: sum === payload[payload.length - 1] };
}

/** A 14-bit value as two 7-bit bytes, least significant first. */
export function to14(value: number): [number, number] {
  if (!Number.isInteger(value) || value < 0 || value > 0x3fff) {
    throw new RangeError(`14-bit value must be 0 to 16383, got ${String(value)}`);
  }
  return [value & 0x7f, value >> 7];
}

/** Two 7-bit bytes, least significant first, as one 14-bit value. */
export function from14(lo: number, hi: number): number {
  return (lo & 0x7f) | ((hi & 0x7f) << 7);
}

/** Bytes as upper-case hex pairs separated by spaces, for logs and captures. */
export function hex(bytes: ArrayLike<number>): string {
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

/** The inverse of hex(): "F0 00 01" (spaces optional) to bytes. */
export function fromHex(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '');
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(clean)) throw new Error(`not hex bytes: ${text}`);
  return Uint8Array.from(clean.match(/../g) ?? [], (h) => parseInt(h, 16));
}
