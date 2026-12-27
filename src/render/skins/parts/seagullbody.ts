import { beginBody } from '../body-transform';
import { LIMB_SWING, type SwingPath, swingPath, tailSwing } from '../swing';
import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { webbedFoot } from './thin-limbs';

const FILL = '#f7f7f4', EDGE = '#6a6e76', WING = '#b9bfc8', TIP = '#2b2a30', FEET = '#f5c21b', FEET_EDGE = '#a37a06';
/** Swing strength of the tail feathers: a stiff fan. */
const TAIL = 0.5;

function wingOutline(ctx: CanvasRenderingContext2D, p: SwingPath): void {
  ctx.beginPath(); p.moveTo(-12, 5); p.bezierCurveTo(-24, -1, -38, 5, -41.5, 25);
  p.quadraticCurveTo(-37, 26, -34.5, 22.5); p.quadraticCurveTo(-34.5, 28, -32.5, 30); p.quadraticCurveTo(-28, 28, -27, 23.5);
  p.quadraticCurveTo(-26, 27, -23.5, 28); p.bezierCurveTo(-16, 23, -9, 15, -12, 5); ctx.closePath();
}

/** Wing pointing out and down from the shoulder, three black feather tips at the end; `s` is the side (-1 near, at the back; 1 far, in front). */
function wing(ctx: CanvasRenderingContext2D, f: PartFrame, s: 1 | -1): void {
  ctx.save();
  // The body covers the root of the far wing, so that one is larger
  if (s === 1) ctx.scale(-1, 1); else { ctx.translate(-8, 0); ctx.scale(0.8, 0.95); }
  const p = swingPath(ctx, f, [-14, 8], [-30, 20], LIMB_SWING, s === 1 ? (f.facing === 1 ? -1 : 1) : f.facing);
  wingOutline(ctx, p); ctx.fillStyle = WING; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.beginPath(); p.moveTo(-44, 15); p.quadraticCurveTo(-32, 17, -20, 27); p.lineTo(-20, 34); p.lineTo(-44, 34); ctx.closePath();
  ctx.fillStyle = TIP; ctx.fill();
  ctx.restore();
  wingOutline(ctx, p); ctx.strokeStyle = EDGE; ctx.stroke();
  ctx.restore();
}

/**
 * Seagull costume (#1733): white body, grey wings with black feather tips that stand off on both sides, white tail
 * feathers at the lower back and two yellow webbed feet (`facing`, +x = front). The neck edge stays below the face.
 */
export const seagullbody: SkinPart = {
  id: 'seagullbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const tail = swingPath(ctx, tailSwing(f), [-18, 32], [-34, 37], TAIL, f.facing);
    for (const [x, y] of [[-34, 41], [-39, 36.5], [-41, 31]] as const) {
      ctx.beginPath(); tail.moveTo(-14, 26); tail.lineTo(x + 3, y - 4); tail.quadraticCurveTo(x - 2, y - 1, x + 2, y + 1.5); tail.lineTo(-10, 38); ctx.closePath();
      fillStroke(ctx, FILL, EDGE);
    }
    wing(ctx, f, 1);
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
    wing(ctx, f, -1);
    ctx.restore();
  },
};
