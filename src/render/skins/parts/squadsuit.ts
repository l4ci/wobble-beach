import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { wrapBand } from '../wrap-band';
import { fillStroke } from './hat';
import { squadColors } from './squad-colors';

/** Overall in the colour of the wobble: stand-up collar, zip with a ring, two breast pockets and a belt with a round buckle (+x = front). */
export const squadsuit: SkinPart = {
  id: 'squadsuit', anchor: 'body', swatch: '#ffffff', clipToBody: true,
  draw(ctx, f) {
    const { fill, edge, trim, trimEdge } = squadColors(f);
    beginBody(ctx, f); ctx.lineWidth = 1.4;
    // A patterned body shows through, so two light patterned wobbles stay easy to tell apart.
    if (f.palette.pattern === undefined) { ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46); }
    // collar
    ctx.beginPath(); ctx.moveTo(-41, -6); ctx.quadraticCurveTo(0, 5, 41, -6); ctx.lineTo(41, 0); ctx.quadraticCurveTo(0, 11, -41, 0); ctx.closePath(); fillStroke(ctx, trim, trimEdge);
    // zip and its ring
    ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(4, 5); ctx.lineTo(4, 44); ctx.strokeStyle = trimEdge; ctx.lineWidth = 4.6; ctx.stroke(); ctx.strokeStyle = trim; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(4, 11, 2.6, 0, Math.PI * 2); ctx.lineWidth = 1.4; fillStroke(ctx, trim, trimEdge);
    for (const x of [-20, 13]) {
      ctx.strokeStyle = edge; ctx.beginPath(); ctx.moveTo(x, 13); ctx.lineTo(x, 22); ctx.quadraticCurveTo(x + 6, 25, x + 12, 22); ctx.lineTo(x + 12, 13); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 1, 11); ctx.lineTo(x + 13, 11); ctx.lineTo(x + 12, 15); ctx.lineTo(x, 15); ctx.closePath(); fillStroke(ctx, trim, trimEdge);
    }
    ctx.fillStyle = trim; ctx.strokeStyle = trimEdge; wrapBand(ctx, f, 28, 33.5, 40);
    ctx.beginPath(); ctx.arc(4, 30.7, 4.6, 0, Math.PI * 2); fillStroke(ctx, fill, trimEdge);
    ctx.restore();
  },
};
