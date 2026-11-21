import { curve, ribbon } from './shapes';
import { ell, type PatternSpec, type Shape } from './types';

/** Gingerbread (Christmas): white icing squiggles at the crown, collar and hem, three red gumdrop buttons at the front. */
const wave = (x0: number, x1: number, y: number, amp: number, waves: number, width: number): Shape => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= waves * 8; i++) { const t = i / (waves * 8); pts.push([x0 + (x1 - x0) * t, y + Math.sin(t * waves * Math.PI * 2) * amp]); }
  return ribbon(pts, () => width);
};
const icing: Shape[] = [
  wave(-38, 38, -9, 2.4, 6, 3.2),                                // hem
  ribbon(curve([-26, -78], [-14, -100], [7, -90]), () => 3.2),   // crown, behind the face
  wave(-36, -14, -47, 2, 2, 3),                                  // collar at the back
];

export const gingerbread: PatternSpec = {
  layers: [
    { fill: '#fffaf2', shade: '#e8dccb', shapes: icing },
    { fill: '#e0383e', shade: '#bf262c', shapes: [ell(10, -37, 3.4), ell(12, -26, 3.4), ell(12, -15, 3.4)] },
  ],
};
