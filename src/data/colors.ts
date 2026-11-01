export type ColorName = 'Orange' | 'Blau' | 'Grün' | 'Pink' | 'Gelb' | 'Lila' | 'Rot' | 'Türkis' | 'Weiß';

// [Füllfarbe, helle Farbe]
export const COLORS: Record<ColorName, readonly [string, string]> = {
  Orange: ['#ff7a1a', '#ffb066'], Blau: ['#2f8cff', '#8ac2ff'], Grün: ['#2ecc71', '#8ff0b4'],
  Pink: ['#ff4fa3', '#ffa3d1'], Gelb: ['#ffd21f', '#fff09a'], Lila: ['#9b5cff', '#cdb0ff'],
  Rot: ['#e63946', '#ff8a94'], Türkis: ['#1fc8c8', '#8af0f0'], Weiß: ['#e8e8e8', '#ffffff'],
};

export const COLOR_NAMES = Object.keys(COLORS) as ColorName[];
