import { beginBody } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { webbedFoot } from './limbs';

const FILL = '#f7f7f4', EDGE = '#6a6e76', WING = '#b9bfc8', TIP = '#2b2a30', FEET = '#f5c21b', FEET_EDGE = '#a37a06';

function wingOutline(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath(); ctx.moveTo(-12, 5); ctx.bezierCurveTo(-24, -1, -38, 5, -41.5, 25);
  ctx.quadraticCurveTo(-37, 26, -34.5, 22.5); ctx.quadraticCurveTo(-34.5, 28, -32.5, 30); ctx.quadraticCurveTo(-28, 28, -27, 23.5);
  ctx.quadraticCurveTo(-26, 27, -23.5, 28); ctx.bezierCurveTo(-16, 23, -9, 15, -12, 5); ctx.closePath();
}

/** Wing pointing out and down from the shoulder, three black feather tips at the end; `s` is the side (-1 near, at the back; 1 far, in front). */
function wing(ctx: CanvasRenderingContext2D, s: 1 | -1): void {
  ctx.save();
  // The body covers the root of the far wing, so that one is larger
  if (s === 1) ctx.scale(-1, 1); else { ctx.translate(-8, 0); ctx.scale(0.8, 0.95); }
  wingOutline(ctx); ctx.fillStyle = WING; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.beginPath(); ctx.moveTo(-44, 15); ctx.quadraticCurveTo(-32, 17, -20, 27); ctx.lineTo(-20, 34); ctx.lineTo(-44, 34); ctx.closePath();
  ctx.fillStyle = TIP; ctx.fill();
  ctx.restore();
  wingOutline(ctx); ctx.strokeStyle = EDGE; ctx.stroke();
  ctx.restore();
}

/**
 * Seagull costume (#1733): white body, grey wings with black feather tips that stand off on both sides, white tail
 * feathers at the lower back and two yellow webbed feet (`facing`, +x = front). The neck edge stays below the face.
 */
export const seagullbody: SkinPart = {
  id: 'seagullbody', anchor: 'body', swatch: FILL, clipToBody: true,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    for (const [x, y] of [[-34, 41], [-39, 36.5], [-41, 31]] as const) {
      ctx.beginPath(); ctx.moveTo(-14, 26); ctx.lineTo(x + 3, y - 4); ctx.quadraticCurveTo(x - 2, y - 1, x + 2, y + 1.5); ctx.lineTo(-10, 38); ctx.closePath();
      fillStroke(ctx, FILL, EDGE);
    }
    wing(ctx, 1);
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = FILL; ctx.fillRect(-42, -2, 84, 46);
    // Neck edge
    ctx.strokeStyle = EDGE;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    beginBody(ctx, f);
    for (const x of [-9, 13]) webbedFoot(ctx, x, FEET, FEET_EDGE);
    wing(ctx, -1);
    ctx.restore();
  },
};
