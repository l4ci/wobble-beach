import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { tubes } from './limbs';

const FILL = '#ffd21f', EDGE = '#9a7a00', STRIPE = '#26221c', WING = '#e6f3ff', WING_EDGE = '#7e9fbd', LIMB_EDGE = '#7d6a2c';

/** Wings as drops from a root under the suit: [tip x, tip y, half width]. The lower pair lies under the upper one. */
const WINGS = [[-41, 17, 8], [40, 16, 7], [-39.5, -8, 9.5], [38.5, -7, 8.5]] as const;

/**
 * Bee costume: yellow-black striped suit (`facing`, +x = front) with two pairs of light wings behind it, a sting at the
 * lower back and thin black arms and feet. A low neckline leaves the face clear.
 */
export const beebody: SkinPart = {
  id: 'beebody', anchor: 'body', swatch: FILL, clipToBody: true,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    for (const [tx, ty, r] of WINGS) {
      const x0 = Math.sign(tx) * 14, y0 = 9, l = Math.hypot(tx - x0, ty - y0), nx = -(ty - y0) / l * r, ny = (tx - x0) / l * r;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(x0 + nx, y0 + ny, tx + nx, ty + ny, tx, ty);
      ctx.bezierCurveTo(tx - nx, ty - ny, x0 - nx, y0 - ny, x0, y0); ctx.closePath(); fillStroke(ctx, WING, WING_EDGE);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + (tx - x0) * 0.82, y0 + (ty - y0) * 0.82); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-20, 27); ctx.quadraticCurveTo(-30, 30, -38, 39); ctx.quadraticCurveTo(-26, 41, -14, 37); ctx.closePath(); fillStroke(ctx, STRIPE, LIMB_EDGE);
    tubes(ctx, [[3.6, -24, 10, -33, 15, -36, 24]], STRIPE, LIMB_EDGE, [[-36, 25, 3.2]]);
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = FILL; ctx.fillRect(-42, -2, 84, 46);
    // stripes
    ctx.fillStyle = STRIPE;
    for (const y of [8, 20, 32]) {
      ctx.beginPath(); ctx.moveTo(-42, y - 2); ctx.quadraticCurveTo(0, y + 3, 42, y - 2); ctx.lineTo(42, y + 4); ctx.quadraticCurveTo(0, y + 9, -42, y + 4); ctx.closePath(); ctx.fill();
    }
    // neckline
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    beginBody(ctx, f);
    for (const x of [-10, 13]) { ctx.beginPath(); ctx.ellipse(x, 39, 7.5, 4, 0, 0, Math.PI * 2); fillStroke(ctx, STRIPE, LIMB_EDGE); }
    tubes(ctx, [[3.6, 24, 10, 33, 15, 36, 24]], STRIPE, LIMB_EDGE, [[36, 25, 3.2]]);
    ctx.restore();
  },
};
