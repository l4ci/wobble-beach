import { blobShape, jitterGrid } from './scatter';
import { clearOfFace, type PatternSpec, type Shape } from './types';

/** Leopard rosettes: a tawny centre ringed by broken dark spots; small solid spots between. Near the face, single spots drop out. */
const centres: Shape[] = [], rings: Shape[] = [];
jitterGrid(5, 18, (x, y, rnd) => {
  if (rnd(2) < 0.2) { if (clearOfFace(x, y, 4)) rings.push(blobShape(x, y, 2.6, 2.2, rnd)); return null; }
  if (clearOfFace(x, y, 6)) centres.push(blobShape(x, y, 4.4, 3.8, rnd, 7, 0.3, rnd(3) * 3));
  const gap = Math.floor(rnd(9) * 5), turn = rnd(10) * Math.PI * 2;
  for (let i = 0; i < 5; i++) {
    const a = turn + (i / 5) * Math.PI * 2, sx = x + Math.cos(a) * 6.2, sy = y + Math.sin(a) * 5.6;
    if (i !== gap && clearOfFace(sx, sy, 3.5)) rings.push(blobShape(sx, sy, 2.9, 1.7, k => rnd(11 + i + k), 6, 0.3, a + Math.PI / 2));
  }
  return null;
});

export const leopard: PatternSpec = {
  layers: [
    { fill: '#c07a22', shade: '#9f6215', shapes: centres },
    { fill: '#3a2412', shade: '#22150a', shapes: rings },
  ],
};
