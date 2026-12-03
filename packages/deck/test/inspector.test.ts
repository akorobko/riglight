// Key settings (the Property Inspector): what the deck builds for each action from its settings
// and the unit's state, and how the keys follow a change made there.
import { describe, expect, it } from 'vitest';
import type { InspectorField, InspectorView } from '../src/inspector.ts';
import { readInspectorRequest } from '../src/inspector.ts';
import { harness, XL } from './harness.ts';

const field = (view: InspectorView | undefined, key: string): InspectorField => {
  const f = view?.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key}`);
  return f;
};

describe('key settings', () => {
  it('offers the scenes by name and moves the key to the one picked', () => {
    const h = harness();
    h.place('s', 'scene', { scene: 1 });
    h.live();
    const view = h.deck.inspect('s');
    expect(view).toMatchObject({ title: 'Scene', summary: 'Selects scene 1 · Clean.' });
    expect(view?.status.state).toBe('ok');
    const scene = field(view, 'scene');
    expect(scene.options).toHaveLength(8);
    expect(scene.options[1]).toMatchObject({ value: 2, label: '2 · Chorus' });
    expect(h.deck.changeSetting('s', 'scene', 2)).toEqual({ scene: 2 });
    h.run(200);
    expect(h.shown('s')).toMatchObject({ kind: 'scene', n: 2, name: 'Chorus' });
  });

  it('offers the presets, grouped by bank, and the loaded one by default', () => {
    const h = harness();
    h.place('p', 'preset');
    h.live();
    h.run(1000);
    const preset = field(h.deck.inspect('p'), 'preset');
    expect(preset.value).toBeNull();
    expect(preset.options[0]).toMatchObject({
      value: null,
      label: 'The loaded preset (000 · Studio Clean)',
    });
    // Names it has not read show as numbers (a preset key reads its own).
    expect(preset.options.find((o) => o.value === 0)?.label).toBe('000 · Studio Clean');
    expect(preset.options.find((o) => o.value === 1)?.label).toBe('001');
    expect(new Set(preset.options.slice(1).map((o) => o.group)).size).toBeGreaterThan(1);
    expect(h.deck.changeSetting('p', 'preset', 1)).toEqual({ preset: 1 });
  });

  it('lets a block key follow a place in the chain or keep one block', () => {
    const h = harness();
    h.place('b', 'block', { position: 2 });
    h.live();
    const block = field(h.deck.inspect('b'), 'block');
    expect(block.value).toBe('p2');
    const groups = new Set(block.options.map((o) => o.group));
    expect([...groups]).toEqual(['Follows the preset', 'This block always']);
    const fixed = block.options.find((o) => o.group === 'This block always');
    expect(typeof fixed?.value).toBe('number');
    const next = h.deck.changeSetting('b', 'block', fixed?.value ?? null);
    expect(next).toEqual({ block: fixed?.value });
    expect(h.deck.changeSetting('b', 'block', 'p3')).toEqual({ position: 3 });
  });

  it('sets Updates for every key from the Status key, and stores it', () => {
    const h = harness();
    h.place('st', 'status');
    h.live();
    const updates = field(h.deck.inspect('st'), 'updates');
    expect(updates.options.map((o) => o.value)).toEqual(['auto', 'polling', 'realtime']);
    expect(h.deck.changeSetting('st', 'updates', 'polling')).toEqual({});
    expect(h.saved.at(-1)).toMatchObject({ connection: { updates: 'polling' } });
    expect(field(h.deck.inspect('st'), 'updates').value).toBe('polling');
  });

  it('says what a Riglight Slot is now, with nothing to set', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    const view = h.deck.inspect(h.key('xl', 1, 0));
    expect(view?.fields).toHaveLength(0);
    expect(view?.summary).toMatch(/scene 2/i);
  });

  it('refuses settings an action does not have, and reads only what the page may send', () => {
    const h = harness();
    h.place('s', 'scene');
    expect(h.deck.changeSetting('s', 'preset', 3)).toBeUndefined();
    expect(readInspectorRequest({ event: 'set', key: 'scene', value: 2 })).toEqual({
      event: 'set',
      key: 'scene',
      value: 2,
    });
    expect(readInspectorRequest({ event: 'set', key: 'scene', value: [2] })).toBeUndefined();
    expect(readInspectorRequest('hello')).toBeUndefined();
  });

  it('gives preset, scene and block keys a name and a colour of their own', () => {
    const h = harness();
    h.place('b', 'block', { position: 1 });
    h.live();
    const name = field(h.deck.inspect('b'), 'label');
    expect(name).toMatchObject({ value: null, options: [], text: { max: 16 } });
    expect(name.text?.placeholder).not.toBe('');
    const colour = field(h.deck.inspect('b'), 'color');
    expect(colour.colors).toBe(true);
    expect(colour.options[0]).toMatchObject({ value: null });
    // Names are trimmed and cut; colours must be colours; null takes either away.
    let settings = h.deck.changeSetting('b', 'label', '  Cut  ');
    expect(settings).toEqual({ position: 1, label: 'Cut' });
    settings = h.deck.changeSetting('b', 'color', '#FF5A4F');
    expect(settings).toEqual({ position: 1, label: 'Cut', color: '#ff5a4f' });
    expect(h.deck.changeSetting('b', 'color', 'red')).toBeUndefined();
    h.run(200);
    expect(h.shown('b')).toMatchObject({ kind: 'block', label: 'Cut', tint: '#ff5a4f' });
    expect(h.deck.changeSetting('b', 'label', null)).toEqual({ position: 1, color: '#ff5a4f' });
    h.run(200);
    expect(h.shown('b')).not.toMatchObject({ label: 'Cut' });

    h.place('s', 'scene', { scene: 2, label: 'Rhythm', color: '#3ddc84' });
    h.run(200);
    expect(h.shown('s')).toMatchObject({ kind: 'scene', name: 'Rhythm', tint: '#3ddc84' });
    h.place('p', 'preset', { preset: 0, label: 'Song A' });
    h.run(200);
    expect(h.shown('p')).toMatchObject({ kind: 'preset', name: 'Song A' });
    // Keys without a name of their own have no such fields.
    h.place('t', 'tuner');
    expect(h.deck.inspect('t')?.fields.some((f) => f.key === 'label')).toBe(false);
  });
});
