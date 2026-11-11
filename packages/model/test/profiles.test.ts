import { describe, expect, it } from 'vitest';
import { AXE_FX_III, AXE_FX_III_BLOCKS, FM3, FM9, profileForModel } from '../src/index.ts';

describe('device profiles', () => {
  it('name the blocks seen in the first capture', () => {
    // fixtures/captures/axe-fx-iii-fw33.01-2026-11-11.jsonl, step "status-dump".
    const labels = [58, 59, 62, 46, 71, 186, 182, 114, 118, 50, 37, 42, 66, 166, 200].map(
      (id) => AXE_FX_III.block(id).label,
    );
    expect(labels).toEqual([
      'Amp 1',
      'Amp 2',
      'Cab 1',
      'Compressor 1',
      'Delay 2',
      'Feedback Return 1',
      'Feedback Send 1',
      'Filter 1',
      'Drive 1',
      'Graphic EQ 1',
      'Input 1',
      'Output 1',
      'Reverb 1',
      'Looper 1',
      'Preset FC',
    ]);
    expect(AXE_FX_III.block(58)).toMatchObject({ type: 'amp', short: 'AMP1', instance: 1 });
  });

  it('keep unknown IDs usable', () => {
    expect(AXE_FX_III.block(201)).toEqual({
      id: 201,
      type: 'unknown',
      label: 'Block 201',
      short: '201',
      instance: undefined,
    });
  });

  it('have block ranges that do not overlap, with short labels of 4 letters or fewer', () => {
    const seen = new Set<number>();
    for (const t of AXE_FX_III_BLOCKS) {
      expect(t.short.length).toBeLessThanOrEqual(4);
      for (let id = t.first; id < t.first + t.count; id++) {
        expect(seen.has(id), `ID ${String(id)}`).toBe(false);
        seen.add(id);
      }
    }
  });

  it('are found by model byte, the Axe-Fx III by default', () => {
    expect(profileForModel(0x10)).toBe(AXE_FX_III);
    expect(profileForModel(0x11)).toBe(FM3);
    expect(profileForModel(0x12)).toBe(FM9);
    expect(profileForModel(0x55)).toBe(AXE_FX_III);
  });
});
