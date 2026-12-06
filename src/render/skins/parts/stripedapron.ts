import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const BASE = '#fbfaf6', STRIPE = '#ff8fb8', EDGE = '#b04a78';

/** Outline of bib and skirt. */
function outline(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath(); ctx.moveTo(-14, 4); ctx.lineTo(14, 4); ctx.lineTo(16, 19); ctx.lineTo(28, 23); ctx.lineTo(32, 44);
  ctx.lineTo(-32, 44); ctx.lineTo(-28, 23); ctx.lineTo(-16, 19); ctx.closePath();
}

/**
 * Striped seller's apron: bib apron with pink-and-white lengthwise stripes, pink neck straps, waistband and pocket.
 * Its own item next to the chef's apron (`apron`); symmetric, the face stays clear.
 */
export const stripedapron: SkinPart = {
  id: 'stripedapron', anchor: 'body', swatch: STRIPE, clipToBody: true,
  draw(ctx, f) {
    const stripe = f.tint?.fill ?? STRIPE, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Neck straps
    ctx.strokeStyle = edge; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-12, 6); ctx.lineTo(-17, -2); ctx.moveTo(12, 6); ctx.lineTo(17, -2); ctx.stroke();
    // Bib and skirt with stripes
    outline(ctx); ctx.fillStyle = BASE; ctx.fill();
    ctx.save(); outline(ctx); ctx.clip();
    ctx.fillStyle = stripe;
    for (let x = -31; x < 32; x += 8) ctx.fillRect(x, 0, 4, 46);
    ctx.restore();
    outline(ctx); ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.stroke();
    // Waistband and pocket
    ctx.fillStyle = stripe; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-41, 19, 82, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = BASE;
    ctx.beginPath(); ctx.rect(-8, 8, 16, 8); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
