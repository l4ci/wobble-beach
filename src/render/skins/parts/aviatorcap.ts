import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Short stiff leather ear flap: it flops only a little (#2302). */
const STRENGTH = 0.6;
const FILL = '#8a5a2b', EDGE = '#3e2612', STRAP = '#3a2a1c', RIM = '#c9a14a', RIM_EDGE = '#6b4f17', GLASS = '#9fd3e6', SHINE = '#ffffff';

/**
 * Leather aviator cap with ear flap and goggles pushed up, in three-quarter view: the goggles sit at the front above
 * the eyes (+x on side 0, −x on side 1 via `PartFrame.facing`), the visible ear flap hangs at the back of the side of
 * the head. Cap and flap sit close to the head; the eyes stay clear.
 */
export const aviatorcap: SkinPart = {
  id: 'aviatorcap',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    ctx.translate(0, 3);
    // cap, lower at the back than at the front
    ctx.beginPath(); ctx.moveTo(-24, 11); ctx.bezierCurveTo(-26, -9, -12, -14, 1, -14); ctx.bezierCurveTo(15, -14, 25, -8, 25, 7);
    ctx.quadraticCurveTo(9, 3, -6, 8); ctx.quadraticCurveTo(-15, 12, -24, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(1, -14); ctx.quadraticCurveTo(-1, -10, -2, -6); ctx.moveTo(-13, -11); ctx.quadraticCurveTo(-17, -4, -18, 4); ctx.stroke();
    // ear flap at the side of the head; it hangs from its top edge under the cap
    const p = swingPath(ctx, f, [-12, 6], [-13, 13], STRENGTH, f.facing as 1 | -1);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); p.moveTo(-6, 6); p.lineTo(-18, 5); p.quadraticCurveTo(-21, 12, -16, 16); p.quadraticCurveTo(-9, 16.5, -6, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1; ctx.beginPath(); p.moveTo(-8, 8); p.quadraticCurveTo(-17, 8, -15, 13.5); ctx.stroke();
    // goggle strap
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-24, 2); ctx.quadraticCurveTo(0, -8, 25, -1); ctx.lineTo(25, 2.5); ctx.quadraticCurveTo(0, -4.5, -24, 5.5); ctx.closePath();
    fillStroke(ctx, STRAP, STRAP);
    // goggles at the front; the front lens is foreshortened
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(8, -5); ctx.lineTo(12, -5); ctx.strokeStyle = RIM_EDGE; ctx.stroke();
    for (const [x, rx] of [[2.5, 6], [17, 4.6]] as const) {
      ctx.beginPath(); ctx.ellipse(x, -5, rx, 6, 0, 0, Math.PI * 2); fillStroke(ctx, RIM, RIM_EDGE);
      ctx.beginPath(); ctx.ellipse(x, -5, rx - 2, 4, 0, 0, Math.PI * 2); fillStroke(ctx, GLASS, RIM_EDGE);
      ctx.strokeStyle = SHINE; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(x, -5, (rx - 2) * 0.6, 2.4, 0, Math.PI * 1.1, Math.PI * 1.5); ctx.stroke(); ctx.lineWidth = 1.4;
    }
    ctx.restore();
  },
};
