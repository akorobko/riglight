import { describe, expect, it } from 'vitest';
import { hex } from '@riglight/midi';
import { captureName } from '../src/files.ts';
import { Masker } from '../src/mask.ts';
import type { CaptureRecord } from '../src/records.ts';

describe('Masker', () => {
  const masker = new Masker(['Studio-Mac', 'jdoe']);

  it('masks texts in every string, keeping their length', () => {
    const r: CaptureRecord = {
      k: 'note',
      t: 1,
      text: "port Studio-Mac's Network Session, user JDOE",
    };
    expect(masker.record(r)).toEqual({
      k: 'note',
      t: 1,
      text: "port XXXXXXXXXX's Network Session, user XXXX",
    });
  });

  it('masks ASCII inside raw bytes without changing the length', () => {
    const raw = hex(Uint8Array.from([0xf0, ...Buffer.from('xjdoex'), 0xf7]));
    const out = masker.raw(raw);
    expect(out).toBe(hex(Uint8Array.from([0xf0, ...Buffer.from('xXXXXx'), 0xf7])));
    expect(masker.raw('F0 01 F7')).toBe('F0 01 F7');
  });

  it('masks serial numbers in port names, and only there', () => {
    const m = new Masker([]);
    const meta = m.value({
      ports: { inputs: ['Axe-Fx III', 'Interface (12345678) Port 1'], outputs: ['RD-2000'] },
      port: 'Interface 12345678',
      text: 'preset 1234567',
    });
    expect(meta).toEqual({
      ports: { inputs: ['Axe-Fx III', 'Interface (XXXXXXXX) Port 1'], outputs: ['RD-2000'] },
      port: 'Interface XXXXXXXX',
      text: 'preset 1234567',
    });
    expect(m.report()).toEqual(['masked serial numbers in port names 2 time(s)']);
  });

  it('reports lengths and counts, not the texts', () => {
    expect(masker.report().join('\n')).not.toMatch(/Studio|jdoe/i);
  });
});

describe('captureName', () => {
  it('names the device, firmware and date', () => {
    const date = new Date('2026-11-12T10:00:00Z');
    expect(captureName('axe-fx-iii', '32.02', date)).toBe('axe-fx-iii-fw32.02-2026-11-12');
    expect(captureName('axe-fx-iii', '', date)).toBe('axe-fx-iii-fw-unknown-2026-11-12');
    expect(captureName('axe-fx-iii', '../x y', date)).toBe('axe-fx-iii-fw..xy-2026-11-12');
  });
});
