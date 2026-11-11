// Capture files: fixtures/captures/<device>-<firmware>-<date>.jsonl, written as
// <name>.partial.jsonl while recording and renamed when the capture ends.

import { appendFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Masker } from './mask.ts';
import type { CaptureRecord } from './records.ts';

export const CAPTURES_DIR = join(import.meta.dirname, '../../../fixtures/captures');

/** "32.02" -> "fw32.02"; nothing -> "fw-unknown". Only safe file name characters. */
export function captureName(device: string, firmware: string, date: Date): string {
  const fw =
    firmware.trim() === '' ? 'fw-unknown' : `fw${firmware.trim().replace(/[^0-9A-Za-z.]/g, '')}`;
  return `${device}-${fw}-${date.toISOString().slice(0, 10)}`;
}

/** Appends masked records to a partial file; finish() gives it its final name. */
export class CaptureFile {
  readonly partial: string;
  readonly #dir: string;
  readonly #name: string;
  readonly #masker: Masker;

  constructor(dir: string, name: string, masker: Masker) {
    mkdirSync(dir, { recursive: true });
    this.#dir = dir;
    this.#name = name;
    this.#masker = masker;
    this.partial = join(dir, `${name}.partial.jsonl`);
    writeFileSync(this.partial, '');
  }

  write = (record: CaptureRecord): void => {
    appendFileSync(this.partial, `${JSON.stringify(this.#masker.record(record))}\n`);
  };

  /** Renames the partial file; "-interrupted" when the run did not finish. Returns the path. */
  finish(interrupted: boolean): string {
    const base = `${this.#name}${interrupted ? '-interrupted' : ''}`;
    let file = join(this.#dir, `${base}.jsonl`);
    for (let n = 2; existsSync(file); n++) file = join(this.#dir, `${base}-${String(n)}.jsonl`);
    renameSync(this.partial, file);
    return file;
  }
}
