import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#fbfaf6', STRIPE = '#ff8fb8', EDGE = '#b04a78';

/** Outline of the paper hat: flat boat shape with a crease in the middle, a bit lower at the front than the back. */
function crown(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath(); ctx.moveTo(-23, 8); ctx.lineTo(-20, -9);
  ctx.quadraticCurveTo(-11, -19, -2, -12); ctx.quadraticCurveTo(8, -20, 19, -10);
  ctx.lineTo(22, 6); ctx.quadraticCurveTo(0, 2, -23, 8); ctx.closePath();
}

/**
 * Ice cream seller's paper hat: folded boat of white paper with pink lengthwise stripes and a pink cuff
 * at the rim. It sits flat on the head, the facing side (+x on side 0, −x on side 1 via `PartFrame.facing`)
 * a bit lower; the eyes stay clear.
 */
export const sellerhat: SkinPart = {
  id: 'sellerhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    crown(ctx); ctx.fillStyle = fill; ctx.fill();
    // Stripes inside the outline
    ctx.save(); crown(ctx); ctx.clip();
    ctx.fillStyle = STRIPE;
    for (let x = -21; x < 22; x += 7) ctx.fillRect(x, -22, 3, 32);
    ctx.restore();
    crown(ctx); ctx.strokeStyle = edge; ctx.stroke();
    // Cuff at the lower edge
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-23, 8); ctx.lineTo(-22.3, 2.5); ctx.quadraticCurveTo(0, -3.5, 21.3, 0.5);
    ctx.lineTo(22, 6); ctx.quadraticCurveTo(0, 2, -23, 8); ctx.closePath();
    fillStroke(ctx, STRIPE, edge);
    // Fold line from the crease down
    ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(-2, -12); ctx.lineTo(-1, -1.5); ctx.stroke();
    ctx.restore();
  },
};
