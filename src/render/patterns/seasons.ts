import { MAPLE_LEAF } from '../maple-leaf';
import { jitterGrid } from './scatter';
import { clearOfFace, ell, path, poly, type PatternSpec, type Shape } from './types';

/** Meadow (#3143): white, pink and violet flowers with yellow hearts on fresh green. */
const petals: Shape[][] = [[], [], []], hearts: Shape[] = [];
let n = 0;
jitterGrid(31, 17, (x, y, rnd) => { const r = 2.5 + rnd(2) * 0.7; if (!clearOfFace(x, y, r * 2.4)) return null; const k = n++ % 3, off = rnd(3) * 2;
  for (let i = 0; i < 5; i++) { const a = off + i * Math.PI * 0.4; petals[k]!.push(ell(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.82)); } hearts.push(ell(x, y, r * 0.75)); return null; }, 0.4);
export const meadow: PatternSpec = { layers: [{ fill: '#ffffff', shade: '#dcefe0', shapes: petals[0]! }, { fill: '#ff9ccb', shade: '#e87bb0', shapes: petals[1]! }, { fill: '#c9a2ff', shade: '#ab82e6', shapes: petals[2]! }, { fill: '#ffcf33', shade: '#e6ad12', shapes: hearts }] };

/** Ice cream in three layers: strawberry, vanilla, chocolate, with a running edge. */
const drip = (y: number, amp: number, seed: number): Shape => { let d = `M-40 ${y}`; for (let i = 0; i < 8; i++) { const x = -40 + i * 10, up = (i + seed) % 2 ? amp : -amp * 0.6; d += `Q${x + 5} ${y + up * 2} ${x + 10} ${y}`; } return path(d + 'V6H-40Z'); };
export const sundae: PatternSpec = { layers: [{ fill: '#fff0c2', shade: '#f0d99c', shapes: [drip(-42, 3.6, 0)] }, { fill: '#8a5230', shade: '#6d3d20', shapes: [drip(-21, 3.2, 1)] },
  { fill: '#ffffff', shade: '#e9e2ee', shapes: [poly(-22, -78, -20.5, -79, -17, -74, -18.5, -73), poly(-12, -88, -10.6, -89, -8, -84.4, -9.4, -83.4), poly(-26, -57, -24.4, -56.4, -26, -51, -27.6, -51.6)] }, { fill: '#25b7d3', shade: '#1690a8', shapes: [poly(-20, -66, -18.6, -67, -15.4, -62.6, -16.8, -61.6), poly(3, -90, 4.8, -90, 4.8, -85, 3, -85)] }] };

/** Falling leaves in red, brown and orange on ochre. */
const leaves: Shape[][] = [[], [], []];
let leafCount = 0;
jitterGrid(57, 19, (x, y, rnd) => {
  const s = 0.27 + rnd(2) * 0.09, a = rnd(3) * 6.28, c = Math.cos(a) * s, d = Math.sin(a) * s, pts: number[] = [];
  if (!clearOfFace(x, y, 24 * s)) return null;
  for (let i = 0; i < MAPLE_LEAF.length; i += 2) { const u = MAPLE_LEAF[i]!, v = MAPLE_LEAF[i + 1]!; pts.push(x + u * c - v * d, y + u * d + v * c); }
  leaves[leafCount++ % 3]!.push(poly(...pts));
  return null;
}, 0.4);
export const leaffall: PatternSpec = { layers: [
  { fill: '#d2432a', shade: '#a92f1a', shapes: leaves[0]! }, { fill: '#8a4a1c', shade: '#6d3711', shapes: leaves[1]! }, { fill: '#ff8420', shade: '#d9640c', shapes: leaves[2]! },
] };
