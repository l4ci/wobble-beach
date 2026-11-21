import { jitterGrid } from './scatter';
import { heart } from './shapes';
import { clearOfFace, type PatternSpec, type Shape } from './types';

/** Hearts (Valentine's Day): red and pink hearts, slightly turned, on light pink. */
const red: Shape[] = [], pink: Shape[] = [];
jitterGrid(71, 14.5, (x, y, rnd) => {
  const s = 3.4 + rnd(2) * 1.4;
  if (!clearOfFace(x, y, s * 1.2 + 1)) return null;
  (rnd(3) < 0.55 ? red : pink).push(heart(x, y, s, (rnd(4) - 0.5) * 0.8));
  return null;
});

export const hearts: PatternSpec = {
  layers: [
    { fill: '#ff7aa5', shade: '#e85a89', shapes: pink },
    { fill: '#e8304f', shade: '#c21f3c', shapes: red },
  ],
};
