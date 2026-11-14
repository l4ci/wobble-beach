import type { Tint } from '../data/items';

/** Polished gold reflects a bright sky, a narrow light source and a dark horizon.
 * Tight transitions are intentional: broad ramps read as yellow paint. Shared by
 * level parts and CSS swatches; the body uses a brighter profile below.
 */
const STOPS: readonly (readonly [number, string])[] = [
  [0, '#fff8dc'], [0.035, '#ffe7a0'], [0.09, '#b77310'],
  [0.28, '#e9ad22'], [0.39, '#ffdf69'],
  [0.405, '#fff8dc'], [0.42, '#ffffff'], [0.435, '#fff8dc'],
  [0.45, '#e7a91b'], [0.49, '#b8760e'],
  [0.505, '#4a2a05'], [0.60, '#6b3f0a'], [0.615, '#e9ad22'],
  [0.78, '#ffc83d'], [0.90, '#a06208'], [0.965, '#4a2a05'], [1, '#fff0b0'],
];
export const GOLD_CSS = `linear-gradient(135deg, ${STOPS.map(([at, color]) => `${color} ${at * 100}%`).join(', ')})`;

/** The body keeps the head/neck bright for face ink and hanging cosmetics.
 * Its horizon shadow sits on the lower belly. Item reflections above stay fixed.
 */
const BODY_STOPS: readonly (readonly [number, string])[] = [
  [0, '#c68b1b'], [0.07, '#ffe7a0'], [0.085, '#fff8dc'], [0.10, '#ffffff'],
  [0.115, '#fff0b0'], [0.13, '#ffdc76'], [0.58, '#efbf42'],
  [0.65, '#ffe7a0'], [0.675, '#fff8dc'], [0.69, '#ffffff'], [0.705, '#fff8dc'],
  [0.72, '#e5b342'], [0.735, '#b07813'], [0.82, '#b9831b'],
  [0.835, '#f6c348'], [0.94, '#ffd76a'], [1, '#b9831b'],
];

/** The late horizon shadow clears the face on both sides of the curved body. */
export function goldBodyGradient(ctx: CanvasRenderingContext2D, headTop: number): CanvasGradient {
  const gradient = ctx.createLinearGradient(-32, headTop, 32, 0);
  for (const [at, color] of BODY_STOPS) gradient.addColorStop(at, color);
  return gradient;
}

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
