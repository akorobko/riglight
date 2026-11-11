import { describe, expect, it } from 'vitest';
import { keyOf, RigStore, T, type StoreChange } from '../src/index.ts';

function recording(store: RigStore): StoreChange[] {
  const changes: StoreChange[] = [];
  store.subscribe((c) => changes.push(c));
  return changes;
}

describe('RigStore', () => {
  it('holds what the unit reports, with one event per batch', () => {
    const store = new RigStore();
    const changes = recording(store);
    store.applyDevice([
      { target: T.presetNumber, value: 1 },
      { target: T.presetName, value: 'Twd Champ' },
    ]);
    expect(store.value(T.presetName)).toBe('Twd Champ');
    expect(store.get(T.presetNumber)?.state).toBe('confirmed');
    expect(changes).toHaveLength(1);
    expect([...(changes[0]?.keys ?? [])]).toEqual(['preset/number', 'preset/name']);
    store.applyDevice([{ target: T.presetNumber, value: 1 }]);
    expect(changes).toHaveLength(1);
  });

  it('confirms a pending write when the unit reports the same value', () => {
    const store = new RigStore();
    store.applyDevice([{ target: T.scene, value: 0 }]);
    store.setPending(T.scene, 3);
    expect(store.get(T.scene)).toMatchObject({ value: 3, state: 'pending' });
    store.applyDevice([{ target: T.scene, value: 3 }]);
    expect(store.get(T.scene)).toMatchObject({ value: 3, state: 'confirmed' });
  });

  it('keeps a crossing poll reply aside until the confirming request went out', () => {
    const store = new RigStore();
    store.applyDevice([{ target: T.scene, value: 0 }]);
    store.setPending(T.scene, 3);
    store.applyDevice([{ target: T.scene, value: 0 }]);
    expect(store.get(T.scene)).toMatchObject({ value: 3, state: 'pending' });
    store.awaitReply(T.scene);
    store.applyDevice([{ target: T.scene, value: 1 }]);
    expect(store.get(T.scene)).toMatchObject({ value: 1, state: 'confirmed' });
  });

  it('rolls back to the last unit value, or to unknown', () => {
    const store = new RigStore();
    store.applyDevice([{ target: T.bypassed(58), value: false }]);
    store.setPending(T.bypassed(58), true);
    expect(store.rollback(T.bypassed(58))).toBe(true);
    expect(store.get(T.bypassed(58))).toMatchObject({ value: false, state: 'confirmed' });
    expect(store.rollback(T.bypassed(58))).toBe(false);
    store.setPending(T.tempo, 120);
    store.rollback(T.tempo);
    expect(store.get(T.tempo)).toBeUndefined();
    expect(store.deviceValue(T.bypassed(58))).toBe(false);
  });

  it('removes entries by target and clears everything', () => {
    const store = new RigStore();
    store.applyDevice([
      { target: T.bypassed(58), value: false },
      { target: T.channel(58), value: 1 },
      { target: T.scene, value: 2 },
    ]);
    const changes = recording(store);
    store.removeWhere((t) => t.scope === 'block');
    expect(store.size).toBe(1);
    expect(changes).toHaveLength(1);
    store.live.tuner = { note: 9, string: 5, cents: 0, at: 1 };
    store.clear();
    expect(store.size).toBe(0);
    expect(store.live.tuner).toBeUndefined();
  });

  it('reports connection changes once', () => {
    const store = new RigStore();
    const changes = recording(store);
    store.setConnection('probing');
    store.setConnection('probing');
    expect(changes).toEqual([{ keys: new Set(), connection: true }]);
    expect(store.connection).toBe('probing');
  });

  it('gives every target its own key', () => {
    const keys = [
      T.presetNumber,
      T.presetName,
      T.storedPresetName(3),
      T.scene,
      T.sceneName(3),
      T.bypassed(3),
      T.channel(3),
      T.channels(3),
      T.tempo,
      T.looper,
      T.firmware,
    ].map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
