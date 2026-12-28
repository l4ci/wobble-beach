import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { fillStroke } from './hat';

const GREEN = '#2fa866', GREEN_EDGE = '#125031', CREAM = '#fff3d6';

/** Swing strength of the two loose scarf ends. */
const ENDS = 0.8;

/** Thick plain green scarf with a big knot at the front and two short ends with a light fringe (+x = front). */
export const knotscarf: SkinPart = {
  id: 'knotscarf', anchor: 'neck', swatch: GREEN, swing: ENDS,
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    const p = swingPath(ctx, f, [11, 5], [11, 11], ENDS, f.facing);
    for (const [x, y] of [[4, 10.5], [16, 11]]) {
      for (const k of [-3, 0, 3]) { ctx.beginPath(); p.moveTo(x + k, y - 1); p.lineTo(x + k * 1.2, y + 2.2); ctx.strokeStyle = CREAM; ctx.lineWidth = 1.8; ctx.stroke(); }
      ctx.lineWidth = 1.4; ctx.beginPath(); p.moveTo(9, 3); p.lineTo(x - 4.4, y); p.lineTo(x + 4.4, y); p.lineTo(16, 3); ctx.closePath(); fillStroke(ctx, GREEN, GREEN_EDGE);
    }
    const top = facingEdges(edgesAt(f, -4, 24.5), f.facing), low = facingEdges(edgesAt(f, 4, 26.5), f.facing);
    ctx.beginPath(); ctx.moveTo(top.left, -4); ctx.quadraticCurveTo(0, 3, top.right, -4); ctx.lineTo(low.right, 4); ctx.quadraticCurveTo(0, 11, low.left, 4); ctx.closePath(); fillStroke(ctx, GREEN, GREEN_EDGE);
    // folds that run into the knot
    ctx.beginPath(); ctx.moveTo(-17, 1.8); ctx.quadraticCurveTo(-4, 5, 7, 3.4); ctx.moveTo(-8, 6.4); ctx.quadraticCurveTo(0, 7, 6, 5.6); ctx.lineWidth = 1.1; ctx.stroke();
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(12, 3, 5, 4.6, 0.2, 0, Math.PI * 2); fillStroke(ctx, GREEN, GREEN_EDGE);
    ctx.restore();
  },
};
