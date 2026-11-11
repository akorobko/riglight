// Masking (AGENTS.md: captures never reach GitHub with computer names, user names or home
// folders in them). Every occurrence of a masked text becomes the same number of "X", in the
// decoded fields and in the raw bytes alike, so lengths and checksums' positions stay valid.
// Port names can carry a computer's name ("Studio Mac's Network Session"), so they are masked
// too, and so are serial numbers in them: other devices put theirs in their port names (an
// audio interface showed up as "Interface (12345678) Port 1"). The public protocol itself has
// no serial number.

import { homedir, hostname, userInfo } from 'node:os';
import { basename } from 'node:path';
import { fromHex, hex } from '@riglight/midi';
import type { CaptureRecord } from './records.ts';

/** Texts shorter than this are not masked: they would hit ordinary words and hex. */
const MIN_LENGTH = 3;

/** A serial number in a port name: six or more digits, alone or in brackets. */
const SERIAL = /(?<![\w.])\d{6,}(?![\w.])/g;

/** Fields that hold MIDI port names. */
const PORT_FIELDS = new Set(['ports', 'inputs', 'outputs', 'port', 'output']);

/** The texts that identify this computer and person, plus any extra ones (--mask). */
export function maskTexts(extra: readonly string[] = []): string[] {
  const host = hostname();
  const texts = [host, host.replace(/\.local$/i, ''), ...extra];
  try {
    const user = userInfo().username;
    texts.push(user);
  } catch {
    // No user database entry (some containers): nothing to mask.
  }
  const home = homedir();
  texts.push(home, basename(home));
  // Longest first, so a home folder is masked before the user name inside it.
  return [...new Set(texts.filter((t) => t.length >= MIN_LENGTH))].sort(
    (a, b) => b.length - a.length,
  );
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class Masker {
  readonly #patterns: { text: string; re: RegExp }[];
  /** How often each text was replaced. */
  readonly counts = new Map<string, number>();

  constructor(texts: readonly string[]) {
    this.#patterns = texts.map((text) => ({ text, re: new RegExp(escape(text), 'gi') }));
  }

  /** The string with every masked text replaced by X. */
  text(value: string): string {
    let out = value;
    for (const { text, re } of this.#patterns) {
      out = out.replace(re, (m) => {
        this.counts.set(text, (this.counts.get(text) ?? 0) + 1);
        return 'X'.repeat(m.length);
      });
    }
    return out;
  }

  /** Raw bytes as hex, with masked texts replaced where they appear as ASCII. */
  raw(rawHex: string): string {
    const bytes = fromHex(rawHex);
    const ascii = String.fromCharCode(...bytes);
    const masked = this.text(ascii);
    if (masked === ascii) return rawHex;
    return hex(Uint8Array.from(masked, (c) => c.charCodeAt(0)));
  }

  /** A port name with masked texts and serial numbers replaced by X. */
  port(name: string): string {
    return this.text(name).replace(SERIAL, (m) => {
      const key = 'serial number';
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
      return 'X'.repeat(m.length);
    });
  }

  /** Any JSON value with every string masked (raw fields as bytes, port names for serials). */
  value(v: unknown, key?: string, inPorts = false): unknown {
    const ports = inPorts || (key !== undefined && PORT_FIELDS.has(key));
    if (typeof v === 'string') {
      if (key === 'raw') return this.raw(v);
      return ports ? this.port(v) : this.text(v);
    }
    if (Array.isArray(v)) return v.map((item) => this.value(item, undefined, ports));
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v).map(([k, item]) => [k, this.value(item, k, ports)]),
      );
    }
    return v;
  }

  record(r: CaptureRecord): CaptureRecord {
    return this.value(r) as CaptureRecord;
  }

  /** What was masked how often, without printing the texts in clear. */
  report(): string[] {
    return [...this.counts].map(([text, n]) =>
      text === 'serial number'
        ? `masked serial numbers in port names ${String(n)} time(s)`
        : `masked a ${String(text.length)}-character text ${String(n)} time(s)`,
    );
  }
}
