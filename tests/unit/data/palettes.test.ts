import { describe, expect, it } from 'vitest';
import { COLOR_NAMES, COLORS, DEFAULT_COLOR, PALETTES, fallbackColor, paletteFor } from '../../../src/data/colors';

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
  it('offers 30 colours in one hue gradient: warm to cool, then pinks, neutrals last', () => {
    expect(COLOR_NAMES).toEqual([
      'Bordeaux', 'Rot', 'Koralle', 'Pfirsich', 'Orange', 'Braun', 'Sand', 'Gold', 'Senf', 'Gelb',
      'Oliv', 'Limette', 'Grün', 'Dunkelgrün', 'Mint', 'Türkis', 'Petrol', 'Hellblau', 'Blau', 'Navy',
      'Lavendel', 'Lila', 'Beere', 'Magenta', 'Pink', 'Rosa', 'Weiß', 'Schneemann', 'Grau', 'Schwarz',
      'Sonnenuntergang',
      'Tarnfarbe',
      'Zebra',
      'Leopard',
      'Pastellregenbogen',
      'Giraffe',
      'Kuh',
      'Tiger',
      'Dalmatiner',
      'Frosch',
      'Konfetti',
      'Herzen',
      'Kleeblatt',
      'Ostereier',
      'Skelett',
      'Zombie',
      'Lebkuchen',
      'Raureif',
    ]);
    expect(COLORS['Hellblau']).toEqual(['#7fd3ff', '#c6ecff']);
    expect(COLORS['Schwarz']).toEqual(['#2a2d3a', '#5c6070']);
  });
  it('line contrasts with base by at least 1.6 (either direction)', () => {
    for (const n of COLOR_NAMES) {
      const a = lum(PALETTES[n].base), b = lum(PALETTES[n].line);
      expect(Math.max(a, b) / Math.min(a, b), n).toBeGreaterThanOrEqual(1.6);
    }
  });
  it('Hellblau and Mint pin a darker outline because the formula is too faint', () => {
    expect(PALETTES['Hellblau']).toMatchObject({ line: '#0096e5', gloss: true });
    expect(PALETTES['Mint']).toMatchObject({ line: '#09bf7f', gloss: true });
  });
  it('Schwarz uses a fixed light outline and no gloss', () => {
    expect(PALETTES['Schwarz']).toMatchObject({ line: '#d8dce6', shade: '#1a1c26', gloss: false });
  });
  it('Grau follows the formula', () => {
    expect(PALETTES['Grau']).toMatchObject({ line: '#52667e', shade: '#6c7b8d', gloss: true });
  });
  it('Weiß uses the fixed grey outline and no gloss', () => {
    expect(PALETTES['Weiß']).toMatchObject({ line: '#9aa3ad', shade: '#d6dde4', gloss: false });
    expect(PALETTES['Orange'].gloss).toBe(true);
  });
  it('the eight new colours carry the approved fill and light values and formula outlines', () => {
    expect(COLORS['Limette']).toEqual(['#9ad81f', '#d4f58a']);
    expect(COLORS['Senf']).toEqual(['#c49a12', '#ead27a']);
    expect(PALETTES['Bordeaux']).toMatchObject({ line: '#3a0918', shade: '#591328', gloss: true });
    expect(PALETTES['Pfirsich']).toMatchObject({ line: '#ff5d05', shade: '#ff772e', gloss: true });
  });
  it('paletteFor finds by fill and falls back to Orange', () => {
    expect(paletteFor('#2f8cff')).toBe(PALETTES['Blau']);
    expect(paletteFor('#000000')).toBe(PALETTES['Orange']);
  });
});

describe('fallback colours', () => {
  it('pick by contrast order, not display order, and stay inside the pool', () => {
    expect(fallbackColor(['Rot'])).toBe('Orange');
    expect(fallbackColor(['Orange'])).toBe('Blau');
    expect(fallbackColor(['Orange', 'Blau', 'Rot'], ['Rot', 'Orange', 'Blau', 'Gold'])).toBe('Gold');
    expect(fallbackColor(['Rot'], ['Rot'])).toBeUndefined();
  });
  it('paletteFor falls back to the default colour palette', () => {
    expect(paletteFor('#000001')).toBe(PALETTES[DEFAULT_COLOR]);
  });
});
