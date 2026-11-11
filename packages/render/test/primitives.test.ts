import { describe, expect, it } from 'vitest';
import {
  contrast,
  DARK,
  document,
  el,
  escapeXml,
  formatBpm,
  formatCents,
  formatPreset,
  HIGH_CONTRAST,
  isHex,
  mix,
  noteName,
  stringName,
  num,
  roundedRect,
  THEMES,
} from '../src/index.ts';

describe('svg', () => {
  it('rounds numbers to 0.1 px', () => {
    expect(num(12)).toBe('12');
    expect(num(12.26)).toBe('12.3');
    expect(num(-0.04)).toBe('0');
    expect(num(-3.25)).toBe('-3.2');
  });

  it('escapes attribute values and leaves out undefined ones', () => {
    expect(escapeXml(`a<b>&"'`)).toBe('a&#60;b&#62;&#38;&#34;&#39;');
    expect(el('rect', { x: 1, y: undefined, fill: '#fff' })).toBe('<rect x="1" fill="#fff"/>');
    expect(el('g', {}, '<path/>')).toBe('<g><path/></g>');
  });

  it('wraps a key in an SVG scaled to its size', () => {
    const svg = document('<path/>', 96);
    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 144 144"><path/></svg>',
    );
  });

  it('rounds corners with cubic curves, not arcs', () => {
    const d = roundedRect({ x: 0, y: 0, w: 40, h: 20 }, [4, 4, 0, 30]);
    expect(d).not.toMatch(/A/);
    expect(d.match(/C/g)).toHaveLength(3);
    expect(d.endsWith('Z')).toBe(true);
  });
});

describe('color', () => {
  it('mixes colours', () => {
    expect(mix('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mix('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mix('#000', '#fff', 0.5)).toBe('#808080');
    expect(() => mix('red', '#fff', 0.5)).toThrow();
  });

  it('measures WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 6);
    expect(isHex('#a1b2c3')).toBe(true);
    expect(isHex('#a1b2c')).toBe(false);
  });
});

describe('format', () => {
  it('formats preset numbers like the front panel', () => {
    expect(formatPreset(0)).toBe('000');
    expect(formatPreset(12)).toBe('012');
    expect(formatPreset(1023)).toBe('1023');
    expect(formatPreset(undefined)).toBe('––');
    expect(formatPreset(-1)).toBe('––');
  });

  it('formats tempo and cents with a true minus', () => {
    expect(formatBpm(120)).toBe('120');
    expect(formatBpm(119.6)).toBe('120');
    expect(formatBpm(undefined)).toBe('––');
    expect(formatCents(12)).toBe('+12');
    expect(formatCents(-3.2)).toBe('−3');
    expect(formatCents(0.4)).toBe('0');
  });

  it('names notes and strings', () => {
    expect(noteName(0)).toEqual({ letter: 'C', sharp: false });
    expect(noteName(6)).toEqual({ letter: 'F', sharp: true });
    expect(noteName(9)).toEqual({ letter: 'A', sharp: false });
    expect(noteName(13)).toEqual({ letter: 'C', sharp: true });
    expect(stringName(0)).toBe('6th');
    expect(stringName(5)).toBe('1st');
    expect(stringName(9)).toBe('');
  });
});

describe('themes', () => {
  it.each(Object.values(THEMES))('$name keeps text readable', (theme) => {
    for (const s of [theme.normal, theme.lit]) {
      expect(contrast(s.text, s.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.subtext, s.background)).toBeGreaterThanOrEqual(4.5);
    }
    // Offline is greyed out on purpose, but "OFFLINE" must still be legible.
    expect(contrast(theme.offline.subtext, theme.offline.background)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.accent.activeInk, theme.accent.active)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.values(THEMES))('$name keeps to three text sizes, legible at 96 px', (theme) => {
    // Smallest text at least 10 px on the XL; values at least 26 px on the 144 canvas.
    expect((theme.type.small * 96) / 144).toBeGreaterThanOrEqual(10);
    expect(theme.type.large).toBeGreaterThanOrEqual(26);
    expect(theme.type.small).toBeLessThan(theme.type.medium);
    expect(theme.type.medium).toBeLessThan(theme.type.large);
  });

  it('high contrast is at least as strong as dark', () => {
    expect(contrast(HIGH_CONTRAST.normal.text, HIGH_CONTRAST.normal.background)).toBeGreaterThan(
      contrast(DARK.normal.text, DARK.normal.background),
    );
    expect(HIGH_CONTRAST.frame.pending).toBeGreaterThan(DARK.frame.pending);
  });
});
