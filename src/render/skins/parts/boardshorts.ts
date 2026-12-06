import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#1e86c8', EDGE = '#0c3f66', STRIPE = '#fff8ee', STRIPE_EDGE = '#f4c64e', CORD = '#fff8ee';

/**
 * Boardshorts (#1728): knee-length surf shorts in the variant colour, cut to the body, with waistband and drawstring at
 * the front, a bold white side stripe with a yellow edge and a leg slit in the middle. Symmetric, no `facing`.
 */
export const boardshorts: SkinPart = {
  id: 'boardshorts', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // shorts: from waistband to hem, leg slit in the middle
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-42, 17); ctx.lineTo(42, 17); ctx.lineTo(42, 44); ctx.lineTo(3, 44);
    ctx.quadraticCurveTo(0, 33, -3, 44); ctx.lineTo(-42, 44); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // side stripe
    for (const s of [-1, 1]) {
      ctx.fillStyle = STRIPE_EDGE;
      ctx.beginPath(); ctx.moveTo(s * 15, 21); ctx.lineTo(s * 24, 21); ctx.lineTo(s * 27, 44); ctx.lineTo(s * 17, 44); ctx.closePath(); ctx.fill();
      ctx.fillStyle = STRIPE;
      ctx.beginPath(); ctx.moveTo(s * 17, 21); ctx.lineTo(s * 22, 21); ctx.lineTo(s * 25, 44); ctx.lineTo(s * 19, 44); ctx.closePath(); ctx.fill();
    }
    // waistband with drawstring
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.rect(-42, 17, 84, 4); ctx.fill();
    ctx.strokeStyle = CORD; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-2, 19); ctx.quadraticCurveTo(-4, 23, -5, 27); ctx.moveTo(2, 19); ctx.quadraticCurveTo(4, 23, 5, 27); ctx.stroke();
    ctx.fillStyle = CORD;
    ctx.beginPath(); ctx.arc(-5, 27, 1.3, 0, Math.PI * 2); ctx.arc(5, 27, 1.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
