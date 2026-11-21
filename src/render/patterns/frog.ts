import { blobShape, jitterGrid } from './scatter';
import { clearOfFace, ell, type PatternSpec } from './types';

/** Frog: dark green spots on the back and head, a pale yellow belly at the front. */
const BELLY = { x: 11, y: -20, rx: 19, ry: 16 };
const inBelly = (x: number, y: number, r: number) => ((x - BELLY.x) / (BELLY.rx + r)) ** 2 + ((y - BELLY.y) / (BELLY.ry + r)) ** 2 < 1;
const spots = jitterGrid(53, 13, (x, y, rnd) => {
  const r = 2.4 + rnd(2) * 2;
  return clearOfFace(x, y, r + 1) && !inBelly(x, y, r + 1) ? blobShape(x, y, r, r * 0.85, rnd, 7, 0.4, rnd(3) * 3) : null;
});

export const frog: PatternSpec = {
  layers: [
    { fill: '#dff0a2', shade: '#c3d77f', shapes: [ell(BELLY.x, BELLY.y, BELLY.rx, BELLY.ry, 0.1)] },
    { fill: '#2e7a24', shade: '#235e1b', shapes: spots },
  ],
};
