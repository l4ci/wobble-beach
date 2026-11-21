import { blobShape, jitterGrid, hash01 } from './scatter';
import { curve, ribbon } from './shapes';
import { clearOfFace, type PatternSpec, type Shape } from './types';

/** Zombie (Halloween): grey-green skin with rot patches, a torn faded-blue shirt and black stitches. */
const rot = jitterGrid(113, 16, (x, y, rnd) => {
  const r = 3 + rnd(2) * 2.5;
  return clearOfFace(x, y, r + 1) && y < -40 && rnd(3) < 0.75 ? blobShape(x, y, r, r * 0.7, rnd, 8, 0.5, rnd(4) * 3) : null;
});

// Ragged shirt over the lower body: a zigzag hem at the top, torn lower at the front
const hem: string[] = [];
for (let i = 0; i <= 16; i++) {
  const x = -40 + i * 5, y = -44 + (x > 0 ? 3 : 0) + (i % 2 ? -3.5 : 1.5) + hash01(127, i) * 2.5;
  hem.push(`${x} ${y.toFixed(2)}`);
}
const shirt: Shape = { kind: 'path', d: `M${hem.join('L')}L40 6L-40 6Z` };
const holes = [blobShape(-13, -26, 6.5, 4.5, k => hash01(131, k), 8, 0.6), blobShape(13, -12, 5, 3.6, k => hash01(137, k), 8, 0.6), blobShape(-26, -6, 4, 3, k => hash01(139, k), 7, 0.6)];

const stitch = (a: readonly [number, number], b: readonly [number, number], ticks: number): Shape[] => {
  const out: Shape[] = [ribbon(curve(a, [(a[0] + b[0]) / 2 + 2, (a[1] + b[1]) / 2], b), () => 1.7)];
  for (let i = 1; i <= ticks; i++) {
    const t = i / (ticks + 1), x = a[0] + (b[0] - a[0]) * t + 1, y = a[1] + (b[1] - a[1]) * t;
    const nx = -(b[1] - a[1]), ny = b[0] - a[0], len = Math.hypot(nx, ny);
    out.push(ribbon([[x - nx / len * 2.4, y - ny / len * 2.4], [x + nx / len * 2.4, y + ny / len * 2.4]], () => 1.4));
  }
  return out;
};

export const zombie: PatternSpec = {
  layers: [
    { fill: '#6c8c4f', shade: '#57733f', shapes: rot },
    { fill: '#5f7389', shade: '#4b5c70', shapes: [shirt] },
    { fill: '#9cbf7a', shade: '#7fa15f', shapes: holes },
    { fill: '#2b3324', shade: '#1d2318', shapes: [...stitch([-24, -86], [-17, -58], 3), ...stitch([-4, -36], [10, -42], 2)] },
  ],
  swatch: [-30, -56, 60, 56],
};
