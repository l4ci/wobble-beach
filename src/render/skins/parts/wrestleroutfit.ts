import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges, wrapBand } from '../wrap-band';
import { fillStroke } from './hat';

const GREEN = '#1f9e6e', EDGE = '#0c4a35', SUN = '#ffb52e', SUN_EDGE = '#9a5a00', PINK = '#f0508c', SHINE = '#ffd9e8', PINK_EDGE = '#8c1c4a';

/** Swing strength of the short cape. */
const CAPE = 0.8;

/** Short cape over the shoulders and shiny trunks with a wide waistband; the chest stays bare (+x = front). */
export const wrestleroutfit: SkinPart = {
  id: 'wrestleroutfit', anchor: 'body', swatch: PINK, clipToBody: true, swing: CAPE,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const p = swingPath(ctx, f, [0, -4], [0, 24], CAPE, f.facing);
    ctx.beginPath(); p.moveTo(-22, -8); p.quadraticCurveTo(-38, 6, -41, 25); p.lineTo(-30, 22); p.lineTo(-18, 27); p.lineTo(18, 27); p.lineTo(30, 22); p.lineTo(41, 25); p.quadraticCurveTo(38, 6, 22, -8); ctx.closePath(); fillStroke(ctx, GREEN, EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    const e = facingEdges(edgesAt(f, 0, 27), f.facing);
    // cape over the shoulders, closed with a round clasp
    for (const [s, w] of [[-1, e.left], [1, e.right]]) { ctx.beginPath(); ctx.moveTo(w + s * 12, -6); ctx.quadraticCurveTo(s * 18, -3, 3, -1); ctx.lineTo(3 + s * 2, 7); ctx.quadraticCurveTo(s * 18, 7, w + s * 12, 14); ctx.closePath(); fillStroke(ctx, GREEN, EDGE); }
    ctx.beginPath(); ctx.arc(3, 3.5, 4.2, 0, Math.PI * 2); fillStroke(ctx, SUN, SUN_EDGE);
    // trunks
    ctx.beginPath(); ctx.moveTo(-41, 22); ctx.lineTo(41, 22); ctx.lineTo(41, 33); ctx.quadraticCurveTo(18, 33, 9, 43); ctx.lineTo(-3, 43); ctx.quadraticCurveTo(-14, 33, -41, 33); ctx.closePath(); fillStroke(ctx, PINK, PINK_EDGE);
    ctx.strokeStyle = SHINE; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-24, 29); ctx.quadraticCurveTo(-14, 28, -7, 33); ctx.moveTo(18, 29); ctx.lineTo(25, 28.5); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.fillStyle = SUN; ctx.strokeStyle = SUN_EDGE; wrapBand(ctx, f, 19, 24.5, 40);
    ctx.restore();
  },
};
