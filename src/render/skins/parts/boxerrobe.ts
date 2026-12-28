import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges, wrapBand } from '../wrap-band';
import { fillStroke } from './hat';

const SATIN = '#2b63d6', SATIN_EDGE = '#132f70', SHINE = '#8db4ff', GOLD = '#ffcf4a', GOLD_EDGE = '#8a6200', STRAP = '#2a2529';

/** Swing strength of the two robe tails. */
const TAILS = 0.5;

/** Satin robe with a wide gold collar, open on the chest, and a champion's belt with a star on a big round plate (+x = front). */
export const boxerrobe: SkinPart = {
  id: 'boxerrobe', anchor: 'body', swatch: SATIN, clipToBody: true, swing: TAILS,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const p = swingPath(ctx, f, [0, 6], [0, 42], TAILS, f.facing);
    for (const s of [-1, 1]) { ctx.beginPath(); p.moveTo(s * 24, 0); p.quadraticCurveTo(s * 39, 16, s * 41, 40); p.quadraticCurveTo(s * 32, 43, s * 18, 41); p.lineTo(s * 10, 10); ctx.closePath(); fillStroke(ctx, SATIN, SATIN_EDGE); }
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    const e = facingEdges(edgesAt(f, 0, 27), f.facing);
    for (const [s, w] of [[-1, e.left], [1, e.right]]) {
      ctx.beginPath(); ctx.moveTo(w + s * 14, -6); ctx.lineTo(3 + s * 15, -5); ctx.lineTo(3, 25); ctx.lineTo(3 + s * 4, 44); ctx.lineTo(w + s * 14, 44); ctx.closePath(); fillStroke(ctx, SATIN, SATIN_EDGE);
      ctx.beginPath(); ctx.moveTo(3 + s * 13, -6); ctx.lineTo(3 + s * 21, -6); ctx.quadraticCurveTo(3 + s * 17, 12, 3 + s * 3, 27); ctx.lineTo(3 - s, 23); ctx.quadraticCurveTo(3 + s * 9, 10, 3 + s * 13, -6); ctx.closePath(); fillStroke(ctx, GOLD, GOLD_EDGE);
      ctx.strokeStyle = SHINE; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(3 + s * 24, 4); ctx.quadraticCurveTo(3 + s * 23, 12, 3 + s * 18, 18); ctx.stroke(); ctx.lineWidth = 1.5;
    }
    ctx.fillStyle = STRAP; ctx.strokeStyle = '#100d10'; wrapBand(ctx, f, 24, 33, 40);
    for (const x of [-17, 23]) { ctx.beginPath(); ctx.roundRect(x - 4.5, 24.5, 9, 8, 2); fillStroke(ctx, GOLD, GOLD_EDGE); }
    ctx.beginPath(); ctx.ellipse(3, 28.5, 11, 9, 0, 0, Math.PI * 2); fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.4 : 5.6; ctx.lineTo(3 + Math.cos(a) * r, 28.8 + Math.sin(a) * r); }
    ctx.closePath(); ctx.lineWidth = 1; fillStroke(ctx, '#ffffff', GOLD_EDGE);
    ctx.restore();
  },
};
