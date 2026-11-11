// Masking (AGENTS.md: captures never reach GitHub with computer names, user names or home
// folders in them). Every occurrence of a masked text becomes the same number of "X", in the
// decoded fields and in the raw bytes alike, so lengths and checksums' positions stay valid.
// Port names can carry a computer's name ("Studio Mac's Network Session"), so they are masked
// too. The public protocol has no serial number; if a capture ever shows one, add it here.

import { homedir, hostname, userInfo } from 'node:os';
import { basename } from 'node:path';
import { fromHex, hex } from '@riglight/midi';
import type { CaptureRecord } from './records.ts';

/** Texts shorter than this are not masked: they would hit ordinary words and hex. */
const MIN_LENGTH = 3;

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

  /** Any JSON value with every string masked (raw fields as bytes). */
  value(v: unknown, key?: string): unknown {
    if (typeof v === 'string') return key === 'raw' ? this.raw(v) : this.text(v);
    if (Array.isArray(v)) return v.map((item) => this.value(item));
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, this.value(item, k)]));
    }
    return v;
  }

  record(r: CaptureRecord): CaptureRecord {
    return this.value(r) as CaptureRecord;
  }

  /** "replaced 3 times: <length> characters" lines, without printing the texts in clear. */
  report(): string[] {
    return [...this.counts].map(
      ([text, n]) => `masked a ${String(text.length)}-character text ${String(n)} time(s)`,
    );
  }
}
