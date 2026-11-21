import { blobShape, hash01 } from './scatter';
import type { PatternSpec } from './types';

/** Cow: a few large, ragged, hand-placed black patches on white; they wrap over the body edge. */
const patch = (n: number, x: number, y: number, rx: number, ry: number, rot = 0) => blobShape(x, y, rx, ry, k => hash01(41 + n, k), 11, 0.6, rot);

export const cow: PatternSpec = {
  layers: [{ fill: '#25252a', shade: '#141418', shapes: [
    patch(0, -20, -82, 10, 12, 0.3),
    patch(1, -6, -30, 17, 11, -0.25),
    patch(2, 24, -10, 12, 9, 0.4),
    patch(3, -32, -16, 9, 13, 0),
    patch(4, 4, -97, 11, 6, 0),
  ] }],
};
