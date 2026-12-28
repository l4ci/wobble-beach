import type { PartFrame } from '../types';

const WHITE = '#ffffff', NAVY = '#33415c';

/** Colours of the Colour Squad parts: fabric and shell in the colour of the wobble, trims in white, or in navy on a very light wobble. */
export function squadColors(f: PartFrame): { fill: string; edge: string; trim: string; trimEdge: string } {
  const { base, line, shade } = f.palette, n = parseInt(base.slice(1), 16);
  const light = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);
  return light > 215 ? { fill: base, edge: line, trim: NAVY, trimEdge: '#18213a' } : { fill: base, edge: light < 70 ? line : shade, trim: WHITE, trimEdge: light < 70 ? '#8a93a5' : line };
}
