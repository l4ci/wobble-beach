import type { Tint } from '../data/items';

/** One reflected band, shared by body paint, level parts and wardrobe swatches. */
const STOPS: readonly (readonly [number, string])[] = [
  [0, '#805116'], [0.22, '#d9a400'], [0.38, '#ffe285'], [0.43, '#fff6c5'],
  [0.49, '#e9bc45'], [0.56, '#9c681b'], [0.76, '#d9a400'], [1, '#f4d477'],
];
export const GOLD_CSS = `linear-gradient(135deg, ${STOPS.map(([at, color]) => `${color} ${at * 100}%`).join(', ')})`;

/** Coordinates are local to the surface, so the reflection follows its normal deformation. */
export function goldGradient(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): CanvasGradient {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [at, color] of STOPS) gradient.addColorStop(at, color);
  return gradient;
}

export function tintFill(ctx: CanvasRenderingContext2D, tint: Tint | undefined, fallback: string,
  bounds: readonly [number, number, number, number]): string | CanvasGradient {
  return tint?.material === 'gold' ? goldGradient(ctx, ...bounds) : tint?.fill ?? fallback;
}
