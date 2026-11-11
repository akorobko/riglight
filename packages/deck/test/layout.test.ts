import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  bankSize,
  DEFAULT_SETTINGS,
  detailKeyAt,
  generatedLayout,
  hasBankKey,
  layoutFor,
  LAYOUTS,
  presetChain,
  readGlobalSettings,
  specFromAction,
  SETTINGS_VERSION,
  BANK_ROWS,
} from '../src/index.ts';
import { AXE_FX_III, RigStore, T } from '@riglight/model';

const GRIDS: [number, number][] = [
  [8, 4],
  [5, 3],
  [4, 2],
  [3, 2],
  [8, 8],
  [5, 1],
  [2, 2],
  [3, 1],
  [2, 1],
  [1, 1],
];

describe('layouts', () => {
  it.each(GRIDS)('fill every page of a %i x %i deck', (columns, rows) => {
    const layout = layoutFor(columns, rows);
    expect(layout.columns).toBe(columns);
    expect(layout.rows).toBe(rows);
    for (const page of layout.pages) {
      expect(page.keys).toHaveLength(columns * rows);
      if (columns * rows >= 3) expect(page.keys.at(-1)).toEqual({ type: 'page' });
      for (const row of BANK_ROWS) {
        // A bank key only where the page has a bank of that row.
        if (hasBankKey(page, row)) expect(bankSize(page, row)).toBeGreaterThan(0);
        // Slots numbered 0 to n - 1.
        const ns = page.keys.flatMap((k) => (k.type === 'slot' && k.row === row ? [k.n] : []));
        expect(ns).toEqual(ns.map((_, i) => i));
      }
    }
  });

  it('give every hand-made model a Perform, Blocks and Presets page', () => {
    for (const layout of LAYOUTS) {
      const names = layout.pages.map((p) => p.name);
      expect(names).toContain('Perform');
      expect(names).toContain('Blocks');
      expect(names).toContain('Presets');
    }
  });

  it('build pages for a grid without a layout of its own', () => {
    expect(layoutFor(8, 8)).toEqual(generatedLayout(8, 8));
    expect(generatedLayout(2, 1).pages).toHaveLength(1);
  });

  it('put the overlay keys in reading order with Back on the last key', () => {
    const keys = Array.from({ length: 6 }, (_, i) =>
      detailKeyAt(3, 2, { column: i % 3, row: Math.floor(i / 3) }, 2),
    );
    expect(keys).toEqual([
      { type: 'detail', control: 'block' },
      { type: 'detail', control: 'channel', channel: 0 },
      { type: 'detail', control: 'channel', channel: 1 },
      { type: 'empty' },
      { type: 'empty' },
      { type: 'detail', control: 'back' },
    ]);
  });
});

describe('the preset chain', () => {
  it('orders blocks by a typical chain and leaves out I/O and unknown IDs', () => {
    const store = new RigStore();
    const ids = [42, 66, 70, 37, 201, 58, 118, 62, 46, 119, 200, 166];
    store.applyDevice(ids.map((id) => ({ target: T.bypassed(id), value: false })));
    expect(presetChain(store, AXE_FX_III).map((b) => b.label)).toEqual([
      'Compressor 1',
      'Drive 1',
      'Drive 2',
      'Amp 1',
      'Cab 1',
      'Delay 1',
      'Reverb 1',
      'Looper 1',
    ]);
  });
});

describe('action settings', () => {
  it('fall back to defaults', () => {
    expect(specFromAction('scene', {})).toEqual({ type: 'scene', n: 1 });
    expect(specFromAction('scene', { scene: 9 })).toEqual({ type: 'scene', n: 1 });
    expect(specFromAction('preset', {})).toEqual({ type: 'preset', preset: undefined });
    expect(specFromAction('block', { block: '58' })).toEqual({ type: 'block', block: { id: 58 } });
    expect(specFromAction('block-channel', { position: 2, channel: 'c' })).toEqual({
      type: 'blockChannel',
      block: { chain: 1 },
      channel: 2,
    });
    expect(specFromAction('looper', { button: 'half' })).toEqual({
      type: 'looper',
      button: 'half',
    });
  });

  it('cover every action but the layout and debug ones', () => {
    for (const a of ACTIONS) {
      const spec = specFromAction(a.kind, {});
      expect(spec.type === 'empty').toBe(a.kind === 'slot' || a.kind === 'test-image');
    }
  });
});

describe('global settings', () => {
  it('complete nothing into the defaults and ask to be written back', () => {
    const read = readGlobalSettings(undefined);
    expect(read.settings).toEqual(DEFAULT_SETTINGS);
    expect(read.changed).toBe(true);
    expect(read.problems).toEqual([]);
  });

  it('keep port names and the Updates setting, and clamp numbers', () => {
    const read = readGlobalSettings({
      version: SETTINGS_VERSION,
      connection: {
        pushInput: ' USB MIDI Interface ',
        output: '',
        updates: 'realtime',
        midiChannel: 20,
      },
      gestures: { longPressMs: 5 },
    });
    expect(read.settings.connection).toEqual({
      pushInput: 'USB MIDI Interface',
      midiChannel: 16,
      updates: 'realtime',
    });
    expect(read.settings.gestures.longPressMs).toBe(200);
    expect(read.problems).toEqual([
      'connection.midiChannel: 20 is above 16',
      'gestures.longPressMs: 5 is below 200',
    ]);
  });

  it('reject an unknown Updates setting', () => {
    const read = readGlobalSettings({ connection: { updates: 'push' } });
    expect(read.settings.connection.updates).toBe('auto');
    expect(read.problems).toEqual(['connection.updates: expected one of auto, polling, realtime']);
  });

  it('never write back settings from a newer build', () => {
    const read = readGlobalSettings({ version: SETTINGS_VERSION + 1, theme: 'dark' });
    expect(read.newer).toBe(true);
    expect(read.changed).toBe(false);
  });

  it('read back what they wrote unchanged', () => {
    const first = readGlobalSettings({ connection: { pushInput: 'DIN' } });
    const again = readGlobalSettings(JSON.parse(JSON.stringify(first.settings)));
    expect(again.changed).toBe(false);
    expect(again.settings).toEqual(first.settings);
  });
});
