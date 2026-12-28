import { beginBody } from '../body-transform';
import { LIMB_SWING, swingPath } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { tubes } from './thin-limbs';

const FILL = '#ffd21f', EDGE = '#9a7a00', STRIPE = '#26221c', WING = '#e6f3ff', WING_EDGE = '#7e9fbd', LIMB_EDGE = '#7d6a2c';

/** Swing strength of the wings: stiff, light skins. */
const WING_SWING = 0.3;
/** Wings as drops from a root under the suit: [tip x, tip y, half width]. The lower pair lies under the upper one. */
const WINGS = [[-41, 17, 8], [40, 16, 7], [-39.5, -8, 9.5], [38.5, -7, 8.5]] as const;

/** Thin arm with a round hand; `s` is the side (-1 near, at the back; 1 far, in front). */
function beeArm(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1): void {
  tubes(ctx, [[3.6, s * 24, 10, s * 33, 15, s * 36, 24]], STRIPE, LIMB_EDGE, [[s * 36, 25, 3.2]], swingPath(ctx, f, [s * 25, 10.5], [s * 34, 19], LIMB_SWING, f.facing));
}

/**
 * Bee costume: yellow-black striped suit (`facing`, +x = front) with two pairs of light wings behind it, a sting at the
 * lower back and thin black arms and feet. A low neckline leaves the face clear.
 */
export const beebody: SkinPart = {
  id: 'beebody', anchor: 'body', swatch: FILL, clipToBody: true, swing: LIMB_SWING,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    for (const [tx, ty, r] of WINGS) {
      const x0 = Math.sign(tx) * 14, y0 = 9, l = Math.hypot(tx - x0, ty - y0), nx = -(ty - y0) / l * r, ny = (tx - x0) / l * r;
      const p = swingPath(ctx, f, [x0, y0], [(x0 + tx) / 2, (y0 + ty) / 2], WING_SWING, f.facing);
      ctx.beginPath(); p.moveTo(x0, y0); p.bezierCurveTo(x0 + nx, y0 + ny, tx + nx, ty + ny, tx, ty);
      p.bezierCurveTo(tx - nx, ty - ny, x0 - nx, y0 - ny, x0, y0); ctx.closePath(); fillStroke(ctx, WING, WING_EDGE);
      ctx.beginPath(); p.moveTo(x0, y0); p.lineTo(x0 + (tx - x0) * 0.82, y0 + (ty - y0) * 0.82); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-20, 27); ctx.quadraticCurveTo(-30, 30, -38, 39); ctx.quadraticCurveTo(-26, 41, -14, 37); ctx.closePath(); fillStroke(ctx, STRIPE, LIMB_EDGE);
    beeArm(ctx, f, 1);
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
    beeArm(ctx, f, -1);
    ctx.restore();
  },
};
