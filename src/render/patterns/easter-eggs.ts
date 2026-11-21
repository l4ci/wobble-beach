import { jitterGrid } from './scatter';
import { turned } from './shapes';
import { clearOfFace, ell, type PatternSpec, type Shape } from './types';

/** Easter eggs: pastel eggs with a white zigzag band, upright or slightly tipped, on light sky blue. Colours take turns. */
const eggs: Shape[][] = [[], [], [], []], bands: Shape[] = [];
const RX = 4.6, RY = 6.1;
let n = 0;
jitterGrid(97, 13, (x, y, rnd) => {
  if (!clearOfFace(x, y, RY - 0.5)) return null;
  const rot = (rnd(2) - 0.5) * 0.9;
  eggs[n++ % 4]!.push(ell(x, y, RX, RY, rot));
  const zig: [number, number][] = [], w = RX * 0.86, steps = 6;
  for (let i = 0; i <= steps; i++) zig.push([-w + i * 2 * w / steps, i % 2 ? -2 : -0.5]);
  for (let i = steps; i >= 0; i--) zig.push([-w + i * 2 * w / steps, (i % 2 ? -2 : -0.5) + 2]);
  bands.push(turned(x, y, rot, zig));
  return null;
}, 0.6);

export const easterEggs: PatternSpec = {
  layers: [
    { fill: '#ff9ec4', shade: '#e87fa8', shapes: eggs[0]! },
    { fill: '#ffd95e', shade: '#e6bd3f', shapes: eggs[1]! },
    { fill: '#8fe3b5', shade: '#6cc896', shapes: eggs[2]! },
    { fill: '#b9a2ff', shade: '#9a80ee', shapes: eggs[3]! },
    { fill: '#ffffff', shade: '#e3ecf4', shapes: bands },
  ],
};
