// Record types of a capture file (JSON Lines, one record per line), documented in
// tools/capture/README.md. Bump FORMAT_VERSION on breaking changes.

import { decodeMessage, describeMessage, hex, type Message } from '@riglight/midi';

export const FORMAT_VERSION = 1;

export interface MetaRecord {
  readonly k: 'meta';
  readonly t: number;
  readonly format: number;
  readonly tool: string;
  readonly toolVersion: string;
  readonly command: string;
  readonly script?: string;
  readonly startedAt: string;
  readonly node: string;
  readonly platform: string;
  readonly arch: string;
  readonly osRelease: string;
  readonly host: string;
  /** Every MIDI port the OS reported at the start. */
  readonly ports: { readonly inputs: readonly string[]; readonly outputs: readonly string[] };
  readonly output: string;
  readonly inputs: readonly string[];
  /** As the person typed it (--firmware), e.g. "32.02"; empty when not given. */
  readonly firmware: string;
  readonly note: string;
}

export interface StepRecord {
  readonly k: 'step';
  readonly t: number;
  readonly id: string;
  readonly phase: 'begin' | 'end';
  readonly kind?: string;
  readonly title?: string;
  /** The protocol question the step answers (begin record). */
  readonly why?: string;
  /** Outcome, e.g. "done", "skipped: ...", "no reply" (end record). */
  readonly result?: string;
  readonly detail?: Readonly<Record<string, unknown>>;
}

/** A decoded message as it is stored: the kind plus its fields, binary data as hex. */
export type JsonMessage = Readonly<Record<string, unknown>> & { readonly kind: string };

export interface TxRecord {
  readonly k: 'tx';
  readonly t: number;
  readonly port: string;
  readonly raw: string;
  readonly text: string;
  readonly step?: string;
}

export interface RxRecord {
  readonly k: 'rx';
  readonly t: number;
  readonly port: string;
  readonly raw: string;
  /** Undefined for MIDI that is not Fractal SysEx. */
  readonly msg?: JsonMessage;
  readonly text: string;
  readonly step?: string;
}

/** A line of the person's own words, or a remark from the runner. */
export interface NoteRecord {
  readonly k: 'note';
  readonly t: number;
  readonly text: string;
  readonly step?: string;
}

export type CaptureRecord = MetaRecord | StepRecord | TxRecord | RxRecord | NoteRecord;

/** A message as JSON: Uint8Array fields become hex strings. */
export function jsonMessage(m: Message): JsonMessage {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(m)) {
    out[key] = value instanceof Uint8Array ? hex(value) : value;
  }
  return out as JsonMessage;
}

/** What a received message is, for an rx record. */
export function describeBytes(bytes: Uint8Array): { msg?: JsonMessage; text: string } {
  const m = decodeMessage(bytes);
  if (!m) return { text: bytes[0] === 0xf0 ? 'other SysEx' : 'not SysEx' };
  return { msg: jsonMessage(m), text: describeMessage(m) };
}

/** Parses a capture file's text; skips blank lines. */
export function parseCapture(text: string): CaptureRecord[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line, i) => {
      try {
        return JSON.parse(line) as CaptureRecord;
      } catch (error) {
        throw new Error(`line ${String(i + 1)} is not JSON`, { cause: error });
      }
    });
}
