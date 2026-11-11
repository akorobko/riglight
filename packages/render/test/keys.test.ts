// What each key kind shows, beyond the pictures: states, text choices and colour contrast.

import { describe, expect, it } from 'vitest';
import {
  blockTypeInfo,
  centsX,
  channelLetter,
  contrast,
  DARK,
  HIGH_CONTRAST,
  isDefaultSceneName,
  litLook,
  looperActivity,
  renderKey,
  themeFor,
  THEMES,
  tunerZone,
  type KeyView,
} from '../src/index.ts';

describe('themes', () => {
  it.each(Object.values(THEMES))('$name keeps lit text readable on every category', (theme) => {
    const colors = [
      ...Object.values(theme.blocks),
      theme.accent.preset,
      theme.accent.scene,
      theme.accent.beat,
      theme.accent.record,
      theme.accent.play,
      theme.accent.overdub,
      theme.accent.active,
      theme.tuner.inTune,
    ];
    for (const c of colors) {
      const l = litLook(theme, c);
      expect(contrast(l.text, l.background), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(l.subtext, l.background), c).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('grows small text on keys under 90 px: 10 px on a 72 px key', () => {
    expect(themeFor(DARK, 96)).toBe(DARK);
    expect(themeFor(DARK, 72).type.small).toBe(DARK.type.compactSmall);
    expect((DARK.type.compactSmall * 72) / 144).toBeGreaterThanOrEqual(10);
    expect(themeFor(HIGH_CONTRAST, 72).type.medium).toBe(HIGH_CONTRAST.type.medium);
  });

  it('draws a 72 px key with the compact type, also at 144 px for a PNG', () => {
    const view: KeyView = { kind: 'scene', n: 3, name: 'Lead' };
    expect(renderKey(view, DARK, 144, 72)).not.toBe(renderKey(view, DARK, 144));
    expect(renderKey(view, DARK, 72)).toBe(
      renderKey(view, DARK, 144, 72).replace('width="144" height="144"', 'width="72" height="72"'),
    );
  });
});

describe('preset and scene keys', () => {
  it('lights the loaded preset and the active scene in their colours', () => {
    const tint = (c: string) => litLook(DARK, c).background;
    expect(renderKey({ kind: 'preset', number: 1, name: 'A', active: true })).toContain(
      tint(DARK.accent.preset),
    );
    expect(renderKey({ kind: 'preset', number: 1, name: 'A' })).not.toContain(
      tint(DARK.accent.preset),
    );
    expect(renderKey({ kind: 'scene', n: 1, active: true })).toContain(tint(DARK.accent.scene));
  });

  it('dashes the frame while a selection is pending', () => {
    expect(renderKey({ kind: 'preset', number: 1, pending: true })).toContain('stroke-dasharray');
    expect(renderKey({ kind: 'preset', number: 1 })).not.toContain('stroke-dasharray');
  });

  it('treats "Scene n" and empty names as no name', () => {
    expect(isDefaultSceneName('Scene 3', 3)).toBe(true);
    expect(isDefaultSceneName('  SCENE  3 ', 3)).toBe(true);
    expect(isDefaultSceneName('', 3)).toBe(true);
    expect(isDefaultSceneName('Scene 4', 3)).toBe(false);
    expect(isDefaultSceneName('Lead', 3)).toBe(false);
  });
});

describe('block keys', () => {
  it('maps block types to icons and categories, unknown to the generic icon', () => {
    expect(blockTypeInfo('amp')).toEqual({ icon: 'amp', category: 'amp' });
    expect(blockTypeInfo('plexDelay')).toEqual({ icon: 'delay', category: 'delay' });
    expect(blockTypeInfo('unknown')).toEqual({ icon: 'generic', category: 'utility' });
    expect(blockTypeInfo(undefined)).toEqual({ icon: 'generic', category: 'utility' });
  });

  it('lights an engaged block in its category colour, never a bypassed one', () => {
    const base = { kind: 'block', type: 'delay', label: 'Delay 1' } as const;
    const tint = litLook(DARK, DARK.blocks.delay).background;
    expect(renderKey({ ...base, bypassed: false })).toContain(tint);
    expect(renderKey({ ...base, bypassed: true })).not.toContain(tint);
    expect(renderKey({ ...base, bypassed: false, missing: true })).not.toContain(tint);
    expect(renderKey({ ...base, bypassed: false, offline: true })).not.toContain(tint);
  });

  it('letters channels A to D', () => {
    expect(channelLetter(0)).toBe('A');
    expect(channelLetter(3)).toBe('D');
    expect(channelLetter(4)).toBe('––');
    expect(channelLetter(undefined)).toBe('––');
  });
});

describe('tuner key', () => {
  it('sorts cents into in tune, close and far', () => {
    expect(tunerZone(DARK, 0)).toBe('inTune');
    expect(tunerZone(DARK, -3)).toBe('inTune');
    expect(tunerZone(DARK, 9)).toBe('close');
    expect(tunerZone(DARK, -40)).toBe('far');
  });

  it('places the needle on the scale and clamps it at the ends', () => {
    const mid = centsX(DARK, 0);
    expect(centsX(DARK, -DARK.tuner.rangeCents)).toBeLessThan(mid);
    expect(centsX(DARK, 500)).toBe(centsX(DARK, DARK.tuner.rangeCents));
    expect(centsX(DARK, -500)).toBe(centsX(DARK, -DARK.tuner.rangeCents));
  });

  it('lights the pad green only when in tune', () => {
    const green = litLook(DARK, DARK.tuner.inTune).background;
    const on = (cents: number): KeyView => ({
      kind: 'tuner',
      on: true,
      push: true,
      reading: { note: 9, cents },
    });
    expect(renderKey(on(1))).toContain(green);
    expect(renderKey(on(20))).not.toContain(green);
    expect(renderKey({ kind: 'tuner', on: true, push: false })).not.toContain(green);
  });
});

describe('tempo and looper keys', () => {
  it('flashes on the beat only with a 5-pin input', () => {
    const flash = litLook(DARK, DARK.accent.beat).background;
    expect(renderKey({ kind: 'tempo', bpm: 120, push: true, beat: true })).toContain(flash);
    expect(renderKey({ kind: 'tempo', bpm: 120, push: true, beat: false })).not.toContain(flash);
    expect(renderKey({ kind: 'tempo', bpm: 120, push: false, beat: true })).not.toContain(flash);
  });

  it('says what the looper is doing, overdub before record', () => {
    const idle = {
      record: false,
      play: false,
      overdub: false,
      once: false,
      reverse: false,
      half: false,
    };
    expect(looperActivity(undefined)).toBe('––');
    expect(looperActivity(idle)).toBe('stopped');
    expect(looperActivity({ ...idle, play: true })).toBe('playing');
    expect(looperActivity({ ...idle, record: true, overdub: true })).toBe('overdubbing');
  });

  it('lights Record red while recording and amber while overdubbing', () => {
    const idle = {
      record: false,
      play: false,
      overdub: false,
      once: false,
      reverse: false,
      half: false,
    };
    const rec = (state: typeof idle): string =>
      renderKey({ kind: 'looper', button: 'record', state });
    expect(rec({ ...idle, record: true })).toContain(litLook(DARK, DARK.accent.record).background);
    expect(rec({ ...idle, overdub: true })).toContain(
      litLook(DARK, DARK.accent.overdub).background,
    );
    expect(rec(idle)).not.toContain(litLook(DARK, DARK.accent.record).background);
  });
});
