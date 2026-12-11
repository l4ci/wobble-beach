import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the drawstring ends: short cords, so low. */
const STRENGTH = 0.6;
const FILL = '#1e86c8', EDGE = '#0c3f66', STRIPE = '#fff8ee', STRIPE_EDGE = '#f4c64e', CORD = '#fff8ee';

/**
 * Boardshorts (#1728): knee-length surf shorts in the variant colour, cut to the body, with waistband and drawstring at
 * the front, a bold white side stripe with a yellow edge and a leg slit in the middle. Symmetric, no `facing`.
 */
export const boardshorts: SkinPart = {
  id: 'boardshorts', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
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
    // the cord ends swing below the waistband with the movement (#2302), the aglets ride on them
    const p = swingPath(ctx, f, [0, 19], [0, 24], STRENGTH, 1);
    ctx.beginPath(); p.moveTo(-2, 19); p.quadraticCurveTo(-4, 23, -5, 27); p.moveTo(2, 19); p.quadraticCurveTo(4, 23, 5, 27); ctx.stroke();
    ctx.fillStyle = CORD;
    ctx.beginPath(); p.rigid(-5, 27, () => ctx.arc(-5, 27, 1.3, 0, Math.PI * 2)); p.rigid(5, 27, () => ctx.arc(5, 27, 1.3, 0, Math.PI * 2)); ctx.fill();
    ctx.restore();
  },
};
