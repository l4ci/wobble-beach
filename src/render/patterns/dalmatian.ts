import { blobShape, jitterGrid } from './scatter';
import { clearOfFace, type PatternSpec } from './types';

/** Dalmatian: many small round black spots of mixed sizes on white. */
const spots = jitterGrid(29, 13.5, (x, y, rnd) => {
  const r = 2.3 + rnd(2) * 2.1;
  return clearOfFace(x, y, r + 0.5) && rnd(3) < 0.9 ? blobShape(x, y, r, r * (0.8 + rnd(5) * 0.25), rnd, 7, 0.2, rnd(6) * 3) : null;
});

export const dalmatian: PatternSpec = {
  layers: [{ fill: '#1f1f24', shade: '#111114', shapes: spots }],
};
