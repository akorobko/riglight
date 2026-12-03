import { T } from '@riglight/model';
import type {
  BankKey,
  BlockChannelKey,
  BlockKey,
  PageKey,
  PresetKey,
  SceneKey,
  StatusKey,
  TempoKey,
  TunerKey,
} from '@riglight/render';
import { describe, expect, it } from 'vitest';
import { readGlobalSettings } from '../src/index.ts';
import { harness, MINI, MK2, NEO, XL } from './harness.ts';

const label = (v: unknown): string | undefined => (v as { label?: string } | undefined)?.label;

describe('the XL layout against the simulator', () => {
  it('shows the Perform page of the demo rig once live', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    const scene1 = h.at('xl', 0, 0) as SceneKey;
    expect(scene1).toMatchObject({ kind: 'scene', n: 1, name: 'Clean', active: true });
    expect(h.at('xl', 4, 0)).toMatchObject({ kind: 'scene', n: 5, name: 'Solo', active: false });
    // The preset's blocks in chain order; Input and Output left out.
    const row1 = Array.from({ length: 8 }, (_, c) => label(h.at('xl', c, 1)));
    expect(row1).toEqual([
      'Comp 1',
      'Amp 1',
      'Cab 1',
      'Chorus 1',
      'Delay 1',
      'Reverb 1',
      undefined,
      undefined,
    ]);
    expect(h.at('xl', 0, 2)).toMatchObject({ kind: 'status', link: 'live', updates: 'polling' });
    expect(h.at('xl', 1, 2)).toMatchObject({ kind: 'preset', current: true, name: 'Studio Clean' });
    // Presets: the bank that holds the loaded preset, with names read from the unit.
    expect(h.at('xl', 0, 3)).toMatchObject({ kind: 'preset', number: 0, active: true });
    h.run(500);
    expect((h.at('xl', 1, 3) as PresetKey).name).toBe('Plexi Crunch');
    expect(h.at('xl', 6, 3)).toMatchObject({ kind: 'bank', row: 'Presets', first: 0, last: 5 });
    expect(h.at('xl', 7, 3)).toMatchObject({ kind: 'page', name: 'Blocks', index: 1, count: 3 });
  });

  it('shows every key offline before the unit answers', () => {
    const h = harness();
    h.fill('xl', XL);
    h.run(100);
    expect(h.at('xl', 0, 0)).toMatchObject({ kind: 'scene', offline: true });
    expect(h.at('xl', 0, 2)).toMatchObject({ kind: 'status', link: 'idle' });
  });

  it('fills the Blocks page from the loaded preset and follows a preset change', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.tap(h.key('xl', 7, 3)); // to Blocks
    expect(h.deck.pageOf('xl').name).toBe('Blocks');
    expect(label(h.at('xl', 0, 1))).toBe('Comp 1');
    // Big Rig: 21 blocks in the dump, 15 a deck shows; all fit on the XL's 23 block keys.
    h.unit.front.loadPreset(3);
    h.run(600);
    const blocks = Array.from({ length: 23 }, (_, i) => h.at('xl', i % 8, 1 + Math.floor(i / 8)))
      .map(label)
      .filter((l) => l !== undefined);
    expect(blocks).toEqual([
      'Comp 1',
      'Drive 1',
      'Drive 3',
      'Amp 1',
      'Amp 2',
      'Cab 1',
      'Cab 2',
      'GEQ 1',
      'GEQ 4',
      'Filter 1',
      'Delay 2',
      'Reverb 1',
      'Send 1',
      'Return 1',
      'Looper 1',
    ]);
  });

  it('toggles a block on tap, pending until the unit confirms', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    const delay = h.key('xl', 4, 1);
    expect(h.shown(delay)).toMatchObject({ label: 'Delay 1', bypassed: true });
    // A block key also has a long press, so the tap fires on key up.
    h.deck.down(delay);
    h.run(100);
    h.deck.up(delay);
    h.run(1);
    expect(h.shown(delay)).toMatchObject({ bypassed: false, pending: true });
    h.run(400);
    expect(h.shown(delay)).toMatchObject({ bypassed: false, pending: false });
    expect(h.rig.store.value(T.bypassed(70))).toBe(false);
  });

  it('shows a front-panel scene change within one poll', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.unit.front.scene(2);
    h.run(260);
    expect(h.at('xl', 2, 0)).toMatchObject({ n: 3, active: true });
    expect(h.at('xl', 0, 0)).toMatchObject({ n: 1, active: false });
  });

  it('opens the block detail overlay on a long press, picks a channel and goes back', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.hold(h.key('xl', 1, 1), 500); // Amp 1
    expect(h.deck.pageOf('xl').detail).toBe(58);
    expect(h.at('xl', 0, 0)).toMatchObject({ kind: 'block', label: 'Amp 1' });
    const channels = [1, 2, 3, 4].map((c) => h.at('xl', c, 0) as BlockChannelKey);
    expect(channels.map((k) => k.select)).toEqual([0, 1, 2, 3]);
    expect(channels.map((k) => k.channel)).toEqual([0, 0, 0, 0]);
    expect(h.at('xl', 5, 0)).toBeUndefined();
    expect(h.at('xl', 7, 3)).toMatchObject({ kind: 'page', name: 'Back', title: 'Amp 1' });
    h.tap(h.key('xl', 3, 0)); // channel C
    h.run(400);
    expect(h.rig.store.value(T.channel(58))).toBe(2);
    expect((h.at('xl', 3, 0) as BlockChannelKey).channel).toBe(2);
    h.tap(h.key('xl', 7, 3));
    expect(h.deck.pageOf('xl').detail).toBeUndefined();
    expect(h.at('xl', 0, 0)).toMatchObject({ kind: 'scene', n: 1 });
  });

  it('closes the overlay after 20 s without a press', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.hold(h.key('xl', 1, 1), 500);
    h.run(19_000);
    expect(h.deck.pageOf('xl').detail).toBe(58);
    h.run(1_500);
    expect(h.deck.pageOf('xl').detail).toBeUndefined();
  });

  it('closes the overlay when the loaded preset has no such block', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.hold(h.key('xl', 0, 1), 500); // Comp 1, which preset 1 does not have
    expect(h.deck.pageOf('xl').detail).toBe(46);
    h.unit.front.loadPreset(1);
    h.run(600);
    expect(h.deck.pageOf('xl').detail).toBeUndefined();
  });

  it('steps presets while a step key is held and loads once on release', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    const up = h.key('xl', 3, 2);
    const loads: number[] = [];
    h.unit.on('rx', (bytes) => {
      // Bank select (CC 0) and the program change.
      if (bytes[0] === 0xb0) loads.push(bytes.length);
    });
    h.deck.down(up);
    h.run(620); // key down, then a repeat at 400 and 500 and 600 ms
    expect((h.shown(up) as { next?: number }).next).toBe(4);
    h.deck.up(up);
    h.run(600);
    expect(loads).toHaveLength(1);
    expect(h.rig.store.value(T.presetNumber)).toBe(4);
  });

  it('moves the presets bank and goes back with a long press', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    const bank = h.key('xl', 6, 3);
    h.tap(bank);
    expect(h.shown(bank)).toMatchObject({ first: 6, last: 11 });
    expect(h.at('xl', 0, 3)).toMatchObject({ kind: 'preset', number: 6 });
    h.hold(bank, 500);
    h.hold(bank, 500);
    expect(h.shown(bank)).toMatchObject({ first: 1020, last: 1023, total: 1024 });
    expect(h.at('xl', 4, 3)).toBeUndefined();
  });

  it('switches Updates with a long press on Status and stores it', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.hold(h.key('xl', 0, 2), 500);
    expect(h.saved.at(-1)).toMatchObject({ connection: { updates: 'polling' } });
    h.hold(h.key('xl', 0, 2), 500);
    expect(h.saved.at(-1)).toMatchObject({ connection: { updates: 'realtime' } });
    h.live();
    expect(h.at('xl', 0, 2)).toMatchObject({ link: 'live' });
  });

  it('leaves the profile on a long press on the page key', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.hold(h.key('xl', 7, 3), 500);
    expect(h.switchedBack).toEqual(['xl']);
  });

  it('goes back a page on a long press on the page key past the first page', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    h.tap(h.key('xl', 7, 3));
    h.tap(h.key('xl', 7, 3));
    expect(h.deck.pageOf('xl').page).toBe(2);
    expect(h.at('xl', 7, 3)).toMatchObject({ kind: 'page', hold: 'PREVIOUS' });
    h.hold(h.key('xl', 7, 3), 500);
    expect(h.deck.pageOf('xl').page).toBe(1);
    h.hold(h.key('xl', 7, 3), 500);
    expect(h.deck.pageOf('xl').page).toBe(0);
    expect(h.at('xl', 7, 3)).toMatchObject({ hold: 'EXIT' });
    expect(h.switchedBack).toEqual([]);
  });
});

describe('Home and the Page action', () => {
  const homeOnBlocks = (h: ReturnType<typeof harness>) => {
    const layout = h.deck.layoutForSize(8, 4);
    h.deck.configure({
      ...readGlobalSettings({}).settings,
      layouts: { '8x4': { ...layout, home: 1 } },
    });
  };

  it('opens the Riglight profile on the Home page', () => {
    const h = harness();
    homeOnBlocks(h);
    h.fill('xl', XL);
    expect(h.deck.pageOf('xl').page).toBe(1);
  });

  it('a Page action flips the pages of its deck: next, previous, Home, a page', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    // The key at the top right gets a Page action instead of its slot.
    const id = h.key('xl', 7, 0);
    h.deck.disappear(id);
    const put = (go: string | number) => {
      h.deck.appear({
        id,
        device: 'xl',
        deck: XL,
        kind: 'page',
        coordinates: { column: 7, row: 0 },
        settings: { go },
      });
      h.run(150);
    };
    put('next');
    h.tap(id);
    expect(h.deck.pageOf('xl').page).toBe(1);
    put('previous');
    h.tap(id);
    expect(h.deck.pageOf('xl').page).toBe(0);
    h.tap(id);
    expect(h.deck.pageOf('xl').page).toBe(2);
    put(3);
    h.tap(id);
    expect(h.deck.pageOf('xl').page).toBe(2);
    put(2);
    h.tap(id);
    expect(h.deck.pageOf('xl').page).toBe(1);
    put('home');
    expect(h.shown(id)).toMatchObject({ kind: 'page', title: 'TO HOME' });
    h.tap(id);
    expect(h.deck.pageOf('xl').page).toBe(0);
    expect(h.shown(id)).toMatchObject({ kind: 'page', title: 'HOME' });
  });

  it('a Page action on another profile only says it cannot', () => {
    const h = harness();
    h.place('p', 'page', { go: 'next' });
    h.tap('p');
    expect(h.alerts).toContain('p');
  });
});

describe('keys without a Riglight Slot', () => {
  it('lists the keys of a deck that hold other actions', () => {
    const h = harness();
    h.fill('xl', XL);
    expect(h.deck.decks()).toEqual([{ device: 'xl', columns: 8, rows: 4, missing: [] }]);
    // Keys given other actions in the app: the slots there go away.
    h.deck.disappear(h.key('xl', 6, 0));
    h.deck.disappear(h.key('xl', 7, 3));
    expect(h.deck.decks()).toEqual([{ device: 'xl', columns: 8, rows: 4, missing: [6, 31] }]);
  });

  it('leaves out decks without slots', () => {
    const h = harness();
    h.place('t', 'tuner');
    expect(h.deck.decks()).toEqual([]);
  });
});

describe('the smaller decks', () => {
  it('banks the Big Rig blocks on a 15-key deck', () => {
    const h = harness();
    h.fill('mk2', MK2);
    h.live();
    h.unit.front.loadPreset(3);
    h.run(600);
    h.tap(h.key('mk2', 4, 2)); // to Blocks
    expect(h.deck.pageOf('mk2').name).toBe('Blocks');
    expect(h.at('mk2', 0, 0)).toMatchObject({ kind: 'preset', current: true });
    expect(label(h.at('mk2', 1, 0))).toBe('Comp 1');
    const bank = h.key('mk2', 3, 2);
    expect(h.shown(bank)).toMatchObject({ row: 'Blocks', first: 1, last: 12, total: 15 });
    h.tap(bank);
    expect(h.shown(bank)).toMatchObject({ first: 13, last: 15 });
    expect([1, 2, 3].map((c) => label(h.at('mk2', c, 0)))).toEqual([
      'Send 1',
      'Return 1',
      'Looper 1',
    ]);
    expect(h.at('mk2', 4, 0)).toBeUndefined();
    // A preset with fewer blocks starts the bank again; they fit, so the bank key is a block.
    h.unit.front.loadPreset(0);
    h.run(600);
    expect(label(h.at('mk2', 1, 0))).toBe('Comp 1');
    expect(h.shown(bank)).toBeUndefined();
  });

  it('banks scenes on a 6-key deck', () => {
    const h = harness();
    h.fill('mini', MINI);
    h.live();
    const pages = (h.at('mini', 2, 1) as PageKey).count;
    expect(pages).toBe(4);
    h.tap(h.key('mini', 2, 1)); // Blocks
    h.tap(h.key('mini', 2, 1)); // Scenes
    expect(h.deck.pageOf('mini').name).toBe('Scenes');
    expect(h.at('mini', 0, 0)).toMatchObject({ kind: 'scene', n: 1 });
    expect(h.at('mini', 1, 1)).toMatchObject({ kind: 'bank', row: 'Scenes', first: 1, last: 4 });
    h.tap(h.key('mini', 1, 1));
    expect(h.at('mini', 0, 0)).toMatchObject({ kind: 'scene', n: 5, name: 'Solo' });
  });

  it('shows the overlay in the 8-key grid', () => {
    const h = harness();
    h.fill('neo', NEO);
    h.live();
    h.tap(h.key('neo', 3, 1)); // Blocks
    h.hold(h.key('neo', 1, 0), 500); // Amp 1
    expect(h.at('neo', 0, 0)).toMatchObject({ kind: 'block', label: 'Amp 1' });
    expect(h.at('neo', 0, 1)).toMatchObject({ kind: 'blockChannel', select: 3 });
    expect(h.at('neo', 3, 1)).toMatchObject({ kind: 'page', name: 'Back' });
  });
});

describe('standalone actions', () => {
  it('reads their settings, with defaults for a freshly dropped action', () => {
    const h = harness();
    h.place('p', 'preset', { preset: 2 });
    h.place('s', 'scene', { scene: 5 });
    h.place('b', 'block', { block: 58 });
    h.place('c', 'block', {});
    h.place('n', 'block', { position: 9 });
    h.place('t', 'tempo');
    h.live();
    h.run(500);
    expect(h.shown('p')).toMatchObject({ number: 2, name: 'Ambient Swells', active: false });
    expect(h.shown('s')).toMatchObject({ n: 5, name: 'Solo' });
    expect(h.shown('b')).toMatchObject({ label: 'Amp 1', bypassed: false, channels: 4 });
    expect(label(h.shown('c'))).toBe('Comp 1');
    expect(h.shown('n')).toMatchObject({ label: 'Block 9', missing: true });
    expect((h.shown('t') as TempoKey).bpm).toBe(120);
  });

  it('open the Riglight profile from any profile, and alert where the model has none', () => {
    const h = harness();
    h.place('o', 'open');
    h.place('x', 'open', {}, 'no-profile');
    h.run(200);
    expect(h.shown('o')).toEqual({ kind: 'launcher' });
    h.live();
    expect(h.shown('o')).toEqual({ kind: 'launcher', device: 'Axe-Fx III' });
    h.tap('o');
    expect(h.opened).toEqual(['other']);
    expect(h.alerts).toEqual([]);
    h.tap('x');
    expect(h.opened).toEqual(['other', 'no-profile']);
    expect(h.alerts).toEqual(['x']);
  });

  it('steps the channel on a long press outside a Riglight layout', () => {
    const h = harness();
    h.place('b', 'block', { block: 58 });
    h.live();
    h.hold('b', 500);
    h.run(400);
    expect(h.rig.store.value(T.channel(58))).toBe(1);
    expect(h.deck.pageOf('other').detail).toBeUndefined();
  });

  it('marks a block the loaded preset does not have', () => {
    const h = harness();
    h.place('b', 'block', { block: 118 });
    h.live();
    expect(h.shown('b')).toMatchObject({ label: 'Drive 1', missing: true });
    h.tap('b');
    expect(h.alerts).toContain('b');
    h.unit.front.loadPreset(1);
    h.run(600);
    expect(h.shown('b')).toMatchObject({ missing: false, bypassed: true });
  });

  it('alerts when a command cannot be sent', () => {
    const h = harness();
    h.place('s', 'scene', { scene: 2 });
    h.run(100);
    h.tap('s');
    expect(h.alerts).toEqual(['s']);
  });

  it('loads a preset and highlights it once the unit answers', () => {
    const h = harness();
    h.place('p', 'preset', { preset: 1 });
    h.live();
    h.tap('p');
    expect(h.shown('p')).toMatchObject({ pending: true });
    h.run(600);
    expect(h.shown('p')).toMatchObject({ active: true, pending: false, name: 'Plexi Crunch' });
  });

  it('shows the loopers state and presses its buttons', () => {
    const h = harness();
    h.place('r', 'looper', { button: 'record' });
    h.live();
    h.tap('r');
    h.run(1200);
    expect(h.shown('r')).toMatchObject({ button: 'record', state: { record: true } });
  });
});

describe('with a 5-pin input', () => {
  it('shows the tuner and flashes the beat', () => {
    const h = harness({ din: true });
    h.unit.unit.state.settings.sendRealtimeSysex = true;
    h.place('t', 'tuner');
    h.place('m', 'tempo');
    h.place('s', 'status');
    h.live();
    expect(h.shown('t')).toMatchObject({ push: true });
    expect((h.shown('t') as TunerKey).on).toBeUndefined();
    expect(h.shown('s')).toMatchObject({ updates: 'realtime' });
    h.tap('t');
    h.run(300);
    const tuner = h.shown('t') as TunerKey;
    expect(tuner.on).toBe(true);
    expect(tuner.reading).toMatchObject({ note: 4, string: 0 });
    let flashes = 0;
    for (let i = 0; i < 40; i++) {
      h.run(50);
      if ((h.shown('m') as TempoKey).beat === true) flashes++;
    }
    // 120 BPM over 2 s: four beats, each lit for a frame or two.
    expect(flashes).toBeGreaterThanOrEqual(4);
    h.tap('t');
    h.run(300);
    expect(h.shown('t')).toMatchObject({ on: false });
    expect((h.shown('t') as TunerKey).reading).toBeUndefined();
  });

  it('says there is no 5-pin input without one', () => {
    const h = harness();
    h.place('t', 'tuner');
    h.place('s', 'status');
    h.live();
    expect(h.shown('t')).toMatchObject({ push: false });
    expect(h.shown('s')).toMatchObject({ updates: 'polling' });
  });
});

describe('the status key', () => {
  it('says why there is no connection', () => {
    const h = harness({ sim: { off: true, usbPort: 'Unrelated' } });
    h.place('s', 'status');
    h.run(1500);
    const s = h.shown('s') as StatusKey;
    expect(s.link).toBe('idle');
    expect(s.message).toBe('No Axe-Fx port');
  });

  it('reads everything again on a tap', () => {
    const h = harness();
    h.place('s', 'status');
    h.live();
    const states: string[] = [];
    h.rig.store.subscribe((c) => {
      if (c.connection) states.push(h.rig.store.connection);
    });
    h.tap('s');
    expect(states).toEqual(['syncing', 'live']);
    expect(h.oks).toEqual(['s']);
    expect(h.rig.store.connection).toBe('live');
  });
});

describe('the loaded preset key', () => {
  it('opens the Presets page on a tap', () => {
    const h = harness();
    h.fill('xl', XL);
    h.live();
    expect(h.at('xl', 1, 2)).toMatchObject({ kind: 'preset', current: true });
    h.tap(h.key('xl', 1, 2));
    expect(h.deck.pageOf('xl').name).toBe('Presets');
  });
});

describe('bank keys', () => {
  it('show the range of a bank', () => {
    const h = harness();
    h.fill('mk2', MK2);
    h.live();
    for (let i = 0; i < 3; i++) h.tap(h.key('mk2', 4, 2));
    expect(h.deck.pageOf('mk2').name).toBe('Presets');
    const bank = h.at('mk2', 3, 2) as BankKey;
    expect(bank).toMatchObject({ row: 'Presets', first: 0, last: 12, total: 1024 });
    expect((h.at('mk2', 0, 0) as BlockKey | PresetKey).kind).toBe('preset');
  });
});
