import { curve, lens, ribbon } from './shapes';
import { ell, FACE_WINDOW, type PatternSpec, type Shape } from './types';

/** Tiger: fewer, bolder black stripes from the back, short of the front; a cream belly. */
function stripes(): Shape[] {
  const out: Shape[] = [];
  for (let n = 0, y = -90; y < 0; n++, y += 11) {
    const dy = (y - FACE_WINDOW.y) / (FACE_WINDOW.ry + 3);
    const end = Math.abs(dy) >= 1 ? (n % 2 ? 6 : 14) : FACE_WINDOW.x - (FACE_WINDOW.rx + 4.5) * Math.sqrt(1 - dy * dy);
    if (end < -22) continue;
    out.push(ribbon(curve([-38, y], [(end - 38) / 2, y + (n % 2 ? 4 : -2)], [end, y + 3]), lens(n % 2 ? 6 : 5, 0.3)));
    if (n % 2 === 0 && end > 0) out.push(ribbon(curve([-36, y + 5.5], [-26, y + 7], [-17, y + 9]), lens(3, 0.3)));   // forked short stripe
  }
  return out;
}

export const tiger: PatternSpec = {
  layers: [
    { fill: '#fde4c2', shade: '#ebc699', shapes: [ell(16, -18, 15, 17, 0.15)] },
    { fill: '#22170f', shade: '#130c06', shapes: stripes() },
  ],
};
