import { jitterGrid, blobShape } from './scatter';
import { clearOfFace, type PatternSpec } from './types';

/** Woodland camouflage: three layers of soft, elongated blotches on khaki green. */
const blotches = (seed: number, cell: number, size: number) => jitterGrid(seed, cell, (x, y, rnd) => {
  const rx = size * (0.8 + rnd(2) * 0.5), ry = rx * (0.45 + rnd(3) * 0.25);
  return clearOfFace(x, y, rx + 1) && rnd(20) < 0.92 ? blobShape(x, y, rx, ry, rnd, 8, 0.55, (rnd(21) - 0.5) * 1.2) : null;
});

export const camouflage: PatternSpec = {
  layers: [
    { fill: '#6e5233', shade: '#56401f', shapes: blotches(11, 15, 9) },
    { fill: '#3f5b2e', shade: '#2f4522', shapes: blotches(23, 14, 8.5) },
    { fill: '#26291f', shade: '#1b1d16', shapes: blotches(37, 17, 6) },
  ],
};
