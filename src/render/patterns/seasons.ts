import { jitterGrid } from './scatter';
import { clearOfFace, ell, type PatternSpec, type Shape } from './types';

/** Meadow (#3143): white, pink and violet flowers with yellow hearts on fresh green. */
const petals: Shape[][] = [[], [], []], hearts: Shape[] = [];
let n = 0;
jitterGrid(31, 17, (x, y, rnd) => { const r = 2.5 + rnd(2) * 0.7; if (!clearOfFace(x, y, r * 2.4)) return null; const k = n++ % 3, off = rnd(3) * 2;
  for (let i = 0; i < 5; i++) { const a = off + i * Math.PI * 0.4; petals[k]!.push(ell(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.82)); } hearts.push(ell(x, y, r * 0.75)); return null; }, 0.4);
export const meadow: PatternSpec = { layers: [{ fill: '#ffffff', shade: '#dcefe0', shapes: petals[0]! }, { fill: '#ff9ccb', shade: '#e87bb0', shapes: petals[1]! }, { fill: '#c9a2ff', shade: '#ab82e6', shapes: petals[2]! }, { fill: '#ffcf33', shade: '#e6ad12', shapes: hearts }] };
