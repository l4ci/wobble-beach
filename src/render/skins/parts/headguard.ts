import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { beginHelmet } from './helmet-face';

const RED = '#d23b3b', RED_EDGE = '#6d1518', PAD = '#ec6a5e';

type Ctx = CanvasRenderingContext2D;

/** Free face in the face frame, open to the bottom. */
function opening(ctx: Ctx): void {
  ctx.moveTo(0, -13.5); ctx.bezierCurveTo(14, -13.5, 17.5, -10, 17.5, 1); ctx.bezierCurveTo(17.5, 9, 13, 12, 14, 18); ctx.lineTo(24, 70); ctx.lineTo(-24, 70);
  ctx.lineTo(-14, 18); ctx.bezierCurveTo(-13, 12, -17.5, 9, -17.5, 1); ctx.bezierCurveTo(-17.5, -10, -14, -13.5, 0, -13.5); ctx.closePath();
}
function guard(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-28, 24); ctx.bezierCurveTo(-34, 2, -21, -12, 0, -12); ctx.bezierCurveTo(22, -12, 34, 2, 31, 25); ctx.quadraticCurveTo(29, 39, 18, 39); ctx.lineTo(-14, 40); ctx.quadraticCurveTo(-26, 39, -28, 24); ctx.closePath();
}

/** Padded head guard: a thick forehead pad, a round pad over each ear and cheek pads. The face stays free (+x = front). */
export const headguard: SkinPart = {
  id: 'headguard', anchor: 'head-top', swatch: RED,
  drawBehind(ctx, f) { beginHat(ctx, f, true); guard(ctx); ctx.fillStyle = RED_EDGE; ctx.fill(); ctx.restore(); },
  draw(ctx, f) {
    beginHelmet(ctx, f, opening, 1.8);
    guard(ctx); fillStroke(ctx, RED, RED_EDGE);
    // seams between the pads
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-29, 6); ctx.quadraticCurveTo(0, -8, 31, 6); ctx.moveTo(-4, -12); ctx.lineTo(-4, -2); ctx.moveTo(13, -10.5); ctx.lineTo(14, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-28, 27); ctx.lineTo(-10, 24); ctx.moveTo(30, 28); ctx.lineTo(24, 26); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-18, 15, 6, 7.5, 0, 0, Math.PI * 2); fillStroke(ctx, PAD, RED_EDGE);
    ctx.beginPath(); ctx.ellipse(-18, 15, 2, 3, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffb3a8'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-20, -3); ctx.quadraticCurveTo(-15, -7.5, -9, -8.5); ctx.stroke();
    ctx.restore();
  },
};
