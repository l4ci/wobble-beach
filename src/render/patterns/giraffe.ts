import { jitterGrid } from './scatter';
import { clearOfFace, type PatternSpec } from './types';

/** Giraffe: angular brown patches with narrow cream gaps between them. */
const patches = jitterGrid(17, 14, (x, y, rnd) => {
  if (!clearOfFace(x, y, 4)) return null;
  const k = 5 + Math.floor(rnd(2) * 2), turn = rnd(3) * Math.PI, pts: number[] = [];
  for (let i = 0; i < k; i++) {
    const a = turn + (i / k) * Math.PI * 2, r = 5.5 + rnd(4 + i) * 1.3;
    pts.push(+(x + Math.cos(a) * r).toFixed(2), +(y + Math.sin(a) * r * 0.92).toFixed(2));
  }
  return { kind: 'poly', pts };
}, 1);

export const giraffe: PatternSpec = {
  layers: [{ fill: '#c0702c', shade: '#9a561d', shapes: patches }],
};
