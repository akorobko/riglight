// Reads the capture files in fixtures/captures for decode/encode tests: every message the unit
// sent (rx) and every message the tools sent (tx), with the file and line for failure messages.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromHex } from '../src/index.ts';

export const CAPTURES_DIR = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'captures');

export interface CapturedMessage {
  readonly file: string;
  readonly line: number;
  readonly dir: 'rx' | 'tx';
  readonly raw: string;
  readonly bytes: Uint8Array;
}

export const captureFiles = (): string[] =>
  readdirSync(CAPTURES_DIR)
    .filter((f) => f.endsWith('.jsonl'))
    .sort();

export function capturedMessages(file: string): CapturedMessage[] {
  const out: CapturedMessage[] = [];
  readFileSync(join(CAPTURES_DIR, file), 'utf8')
    .split('\n')
    .forEach((text, i) => {
      if (text.trim() === '') return;
      const record = JSON.parse(text) as { k: string; raw?: string };
      if ((record.k === 'rx' || record.k === 'tx') && record.raw !== undefined) {
        out.push({ file, line: i + 1, dir: record.k, raw: record.raw, bytes: fromHex(record.raw) });
      }
    });
  return out;
}
