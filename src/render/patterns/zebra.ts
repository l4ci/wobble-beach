import { hash01 } from './scatter';
import { lens, ribbon } from './shapes';
import { FACE_WINDOW, type PatternSpec, type Shape } from './types';

/** Front end of a stripe at height y: stop short of the face window, else run across the body. */
function reach(y: number, full: number): number {
  const dy = (y - FACE_WINDOW.y) / (FACE_WINDOW.ry + 3);
  return Math.abs(dy) >= 1 ? full : FACE_WINDOW.x - (FACE_WINDOW.rx + 4) * Math.sqrt(1 - dy * dy);
}

/** Bold black zebra stripes: wavy, slanting down to the front, wide at the back and pointed at the front. */
function stripes(): Shape[] {
  const out: Shape[] = [];
  for (let n = 0, y = -96; y < 4; n++, y += 9.5) {
    const amp = 1.6 + hash01(7, n) * 1.6, phase = hash01(9, n) * Math.PI * 2, slope = 0.12 + hash01(13, n) * 0.08;
    const end = reach(y + 4, n % 2 ? 24 : 34);
    if (end < -26) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) { const x = -38 + (end + 38) * i / 12; pts.push([x, y + slope * (x + 38) + amp * Math.sin((x + 38) / 22 + phase)]); }
    out.push(ribbon(pts, lens(n % 3 ? 5.8 : 4.8, 0.2)));
  }
  return out;
}

export const zebra: PatternSpec = {
  layers: [{ fill: '#24252c', shade: '#121318', shapes: stripes() }],
};
