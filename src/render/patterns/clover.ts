import { jitterGrid } from './scatter';
import { curve, heart, ribbon } from './shapes';
import { clearOfFace, type PatternSpec, type Shape } from './types';

/** Shamrocks (St. Patrick's Day): three heart leaves around a centre and a short stem, dark on light green. */
const leaves: Shape[] = [];
jitterGrid(83, 17, (x, y, rnd) => {
  const s = 3.3 + rnd(2) * 0.8, turn = (rnd(3) - 0.5) * 1.2;
  if (!clearOfFace(x, y, s * 2.3)) return null;
  for (let i = 0; i < 3; i++) {
    const a = turn - Math.PI / 2 + (i - 1) * (Math.PI * 2 / 3);   // leaf direction; the middle leaf points up
    leaves.push(heart(x + Math.cos(a) * s * 1.05, y + Math.sin(a) * s * 1.05, s, a + Math.PI / 2));
  }
  const b = turn + Math.PI / 2;
  leaves.push(ribbon(curve([x, y], [x + Math.cos(b) * s * 1.6 + s * 0.6, y + Math.sin(b) * s * 1.6], [x + Math.cos(b) * s * 2.6 + s, y + Math.sin(b) * s * 2.4]), () => s * 0.45));
  return null;
});

export const clover: PatternSpec = {
  layers: [{ fill: '#2a8a3c', shade: '#1f6e2f', shapes: leaves }],
};
