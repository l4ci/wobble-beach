import { jitterGrid } from './scatter';
import { turned } from './shapes';
import { clearOfFace, ell, type PatternSpec, type Shape } from './types';

/** Confetti (New Year): small bright paper strips and dots on cream, four colours. */
const bins: Shape[][] = [[], [], [], []];
jitterGrid(61, 9.5, (x, y, rnd) => {
  if (!clearOfFace(x, y, 3.5) || rnd(2) < 0.15) return null;
  const bin = bins[Math.floor(rnd(3) * 4)]!;
  bin.push(rnd(4) < 0.7 ? turned(x, y, rnd(5) * Math.PI, [[-2.9, -1.2], [2.9, -1.2], [2.9, 1.2], [-2.9, 1.2]]) : ell(x, y, 1.8));
  return null;
});

export const confetti: PatternSpec = {
  layers: [
    { fill: '#ff4f8b', shade: '#e0336f', shapes: bins[0]! },
    { fill: '#ffbf00', shade: '#e0a400', shapes: bins[1]! },
    { fill: '#19b3d6', shade: '#0f93b3', shapes: bins[2]! },
    { fill: '#8a5cf0', shade: '#6d40d6', shapes: bins[3]! },
  ],
};
