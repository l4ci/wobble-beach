import { curve, lens, ribbon } from './shapes';
import { ell, path, type PatternSpec, type Shape } from './types';

/**
 * Skeleton (Halloween): the head stays bone white as the skull, the body wears a black suit
 * with spine, ribs and pelvis on it.
 */
const suit = path('M-40 -50Q-22 -53 -6 -49Q10 -45 40 -45L40 6L-40 6Z');
const bones: Shape[] = [];
for (let y = -42; y <= -8; y += 4.4) bones.push(ell(-17 + (y + 42) * 0.06, y, 2.9, 1.9));   // vertebrae
for (const [n, y] of [-39, -32.5, -26, -19.5].entries()) {
  const reach = 17 - n * 1.5;
  bones.push(ribbon(curve([-16, y], [0, y - 6], [reach, y + 1]), lens(3.3, 0.35)));
}
bones.push(ell(-9, -7, 6, 3.6, 0.35), ell(3, -7, 5, 3.2, -0.35));   // pelvis

export const skeleton: PatternSpec = {
  layers: [
    { fill: '#2b2733', shade: '#1c1a22', shapes: [suit] },
    { fill: '#f1ead8', shade: '#d6cdb6', shapes: bones },
  ],
  swatch: [-30, -54, 60, 54],
};
