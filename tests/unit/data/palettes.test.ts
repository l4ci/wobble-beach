import { describe, expect, it } from 'vitest';
import { COLOR_NAMES, COLORS, PALETTES, paletteFor } from '../../../src/data/colors';

const lum = (hex: string): number => {
  const ch = (i: number): number => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
};

describe('palettes', () => {
  it('every colour has a palette whose base is the fill colour', () => {
    for (const n of COLOR_NAMES) {
      expect(PALETTES[n].base).toBe(COLORS[n][0]);
      expect(PALETTES[n].patch).toBe(COLORS[n][1]);
    }
  });
  it('line contrasts with base by at least 1.6', () => {
    for (const n of COLOR_NAMES) expect(lum(PALETTES[n].base) / lum(PALETTES[n].line)).toBeGreaterThanOrEqual(1.6);
  });
  it('Weiß uses the fixed grey outline and no gloss', () => {
    expect(PALETTES['Weiß']).toMatchObject({ line: '#9aa3ad', shade: '#d6dde4', gloss: false });
    expect(PALETTES['Orange'].gloss).toBe(true);
  });
  it('paletteFor finds by fill and falls back to Orange', () => {
    expect(paletteFor('#2f8cff')).toBe(PALETTES['Blau']);
    expect(paletteFor('#000000')).toBe(PALETTES['Orange']);
  });
});
