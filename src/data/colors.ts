export type ColorName = 'Orange' | 'Blau' | 'Grün' | 'Pink' | 'Gelb' | 'Lila' | 'Rot' | 'Türkis' | 'Weiß';

// [Füllfarbe, helle Farbe]
export const COLORS: Record<ColorName, readonly [string, string]> = {
  Orange: ['#ff7a1a', '#ffb066'], Blau: ['#2f8cff', '#8ac2ff'], Grün: ['#2ecc71', '#8ff0b4'],
  Pink: ['#ff4fa3', '#ffa3d1'], Gelb: ['#ffd21f', '#fff09a'], Lila: ['#9b5cff', '#cdb0ff'],
  Rot: ['#e63946', '#ff8a94'], Türkis: ['#1fc8c8', '#8af0f0'], Weiß: ['#e8e8e8', '#ffffff'],
};

export const COLOR_NAMES = Object.keys(COLORS) as ColorName[];

export interface Palette { base: string; line: string; shade: string; patch: string; gloss: boolean }

// Comic-Paletten. line = HSL-Lightness von base −20 Punkte, Sättigung +8 (max 100); shade = Lightness −12 Punkte.
// Von Hand berechnet und als Literale abgelegt. Weiß hat feste graue Kontur. Pink-line liegt mit 1.61 knapp über dem Kontrastminimum 1.6.
export const PALETTES: Record<ColorName, Palette> = {
  Orange: { base: '#ff7a1a', line: '#b34b00', shade: '#dc5c00', patch: '#ffb066', gloss: true },
  Blau: { base: '#2f8cff', line: '#0059c8', shade: '#006cf1', patch: '#8ac2ff', gloss: true },
  Grün: { base: '#2ecc71', line: '#157f42', shade: '#239a55', patch: '#8ff0b4', gloss: true },
  Pink: { base: '#ff4fa3', line: '#e8006f', shade: '#ff1283', patch: '#ffa3d1', gloss: true },
  Gelb: { base: '#ffd21f', line: '#b89300', shade: '#e1b400', patch: '#fff09a', gloss: true },
  Lila: { base: '#9b5cff', line: '#5f00f5', shade: '#751fff', patch: '#cdb0ff', gloss: true },
  Rot: { base: '#e63946', line: '#ac0d19', shade: '#c81926', patch: '#ff8a94', gloss: true },
  Türkis: { base: '#1fc8c8', line: '#0c7575', shade: '#179393', patch: '#8af0f0', gloss: true },
  Weiß: { base: '#e8e8e8', line: '#9aa3ad', shade: '#d6dde4', patch: '#ffffff', gloss: false },
};

export function paletteFor(fill: string): Palette {
  return COLOR_NAMES.map((n) => PALETTES[n]).find((p) => p.base === fill) ?? PALETTES.Orange;
}
