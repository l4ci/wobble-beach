import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#c9a24e', EDGE = '#5c4416', GLOW = '#d8f03c', SILVER = '#e4e9ee', CLASP = '#2a2620';

/** Reflective stripe: yellow, silver middle, yellow; `y` is the top edge. */
function stripe(ctx: CanvasRenderingContext2D, y: number): void {
  ctx.fillStyle = GLOW; ctx.fillRect(-42, y, 84, 6);
  ctx.fillStyle = SILVER; ctx.fillRect(-42, y + 2, 84, 2);
}

/** Fire jacket with two wrap-around reflective stripes, stand-up collar and clasps; symmetric, the collar stays below the face. */
export const firejacket: SkinPart = {
  id: 'firejacket', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // jacket
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    stripe(ctx, 14); stripe(ctx, 32);
    // closure strip with clasps
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 44); ctx.stroke();
    ctx.fillStyle = CLASP;
    for (const y of [8, 25, 40]) ctx.fillRect(-3, y - 1, 6, 2.4);
    // stand-up collar
    ctx.fillStyle = fill; ctx.lineWidth = 1.6;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 1, -2); ctx.lineTo(s * 16, -2); ctx.lineTo(s * 14, 4); ctx.lineTo(s * 1, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
