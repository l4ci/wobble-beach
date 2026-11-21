import { jitterGrid } from './scatter';
import { turned } from './shapes';
import { clearOfFace, type PatternSpec, type Shape } from './types';

/** Hoarfrost (winter): ice facets in two blues and small white sparkles on pale ice. */
const dark: Shape[] = [], light: Shape[] = [], sparkles: Shape[] = [];
jitterGrid(149, 10, (x, y, rnd) => {
  const s = 3.5 + rnd(2) * 2.5;
  if (!clearOfFace(x, y, s + 1)) return null;
  const tri = turned(x, y, rnd(3) * Math.PI * 2, [[0, -s], [s * 0.9, s * 0.6], [-s * 0.8, s * 0.7]]);
  (rnd(4) < 0.5 ? dark : light).push(tri);
  const a = 0.8, b = 2.6, sx = x + 3, sy = y - 3;
  if (rnd(5) < 0.35 && clearOfFace(sx, sy, b + 1)) {
    sparkles.push(turned(sx, sy, 0, [[0, -b], [a, -a], [b, 0], [a, a], [0, b], [-a, a], [-b, 0], [-a, -a]]));
  }
  return null;
});

export const frost: PatternSpec = {
  layers: [
    { fill: '#8fc2e2', shade: '#79b0d4', shapes: dark },
    { fill: '#effaff', shade: '#d4e9f5', shapes: light },
    { fill: '#ffffff', shade: '#f2f9fd', shapes: sparkles },
  ],
};
