import type { PatternSpec, Shape } from './types';

const svgShape = (s: Shape, fill: string): string => {
  if (s.kind === 'ellipse') return `<ellipse cx="${s.x}" cy="${s.y}" rx="${s.rx}" ry="${s.ry}" transform="rotate(${(s.rot * 180 / Math.PI).toFixed(2)} ${s.x} ${s.y})" fill="${fill}"/>`;
  if (s.kind === 'poly') return `<polygon points="${s.pts.join(' ')}" fill="${fill}"/>`;
  return `<path d="${s.d}" fill="${fill}"/>`;
};

/** Default swatch crop: the belly, clear of the face window. */
const BELLY = [-30, -50, 60, 50] as const;

/**
 * CSS background of a pattern swatch, built from the same shapes as the canvas pattern (one source).
 * Returns a value for `style="background:…"`: no double quotes, the SVG is URL-encoded.
 */
export function patternSwatchCss(spec: PatternSpec, base: string): string {
  const [x, y, w, h] = spec.swatch ?? BELLY;
  const shapes = spec.layers.flatMap(layer => layer.shapes.map(s => svgShape(s, layer.fill))).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="xMidYMid slice">${shapes}</svg>`;
  const ground = spec.gradient
    ? `linear-gradient(180deg, ${spec.gradient.fill.map(([o, c]) => `${c} ${Math.round(o * 100)}%`).join(', ')})`
    : base;
  return shapes ? `url('data:image/svg+xml,${encodeURIComponent(svg)}') center / cover no-repeat, ${ground}` : ground;
}
