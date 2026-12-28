import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges } from '../wrap-band';
import { fillStroke } from './hat';
import { squadColors } from './squad-colors';

/** Swing strength of the two short ends. */
const ENDS = 0.8;

/** Narrow plain neckerchief, white or navy to stand out from the wobble, tied at the back with two short pointed ends (+x = front). */
export const squadscarf: SkinPart = {
  id: 'squadscarf', anchor: 'neck', swatch: '#ffffff', swing: ENDS,
  draw(ctx, f) {
    const { trim, trimEdge } = squadColors(f);
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    const top = facingEdges(edgesAt(f, -1, 25), f.facing), low = facingEdges(edgesAt(f, 5, 27), f.facing), x = low.left;
    const p = swingPath(ctx, f, [x, 1], [x - 10, 8], ENDS, f.facing);
    for (const [ex, ey] of [[-6, 13], [-12, 6.5]]) { ctx.beginPath(); p.moveTo(x + 2, 0); p.lineTo(x + ex, ey); p.lineTo(x + 3, 6); ctx.closePath(); fillStroke(ctx, trim, trimEdge); }
    ctx.beginPath(); ctx.moveTo(top.left, -1); ctx.quadraticCurveTo(4, 11, top.right, -1); ctx.lineTo(low.right, 5); ctx.quadraticCurveTo(15, 9, 7, 14); ctx.quadraticCurveTo(-6, 11, low.left, 5); ctx.closePath(); fillStroke(ctx, trim, trimEdge);
    ctx.beginPath(); ctx.moveTo(-17, 4.6); ctx.quadraticCurveTo(-5, 8, 5, 10); ctx.lineWidth = 1; ctx.stroke();
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(x + 1.5, 2.6, 3, 3.6, 0, 0, Math.PI * 2); fillStroke(ctx, trim, trimEdge);
    ctx.restore();
  },
};
