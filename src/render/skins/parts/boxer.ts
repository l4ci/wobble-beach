import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges, wrapBand } from '../wrap-band';
import { beginHat, fillStroke } from './hat';
import { beginHelmet } from './helmet-face';

const RED = '#d23b3b', RED_EDGE = '#6d1518', PAD = '#ec6a5e';
const SATIN = '#2b63d6', SATIN_EDGE = '#132f70', SHINE = '#8db4ff', GOLD = '#ffcf4a', GOLD_EDGE = '#8a6200', STRAP = '#2a2529';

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

/** Swing strength of the two robe tails. */
const TAILS = 0.5;

/** Satin robe with a wide gold collar, open on the chest, and a champion's belt with a star on a big round plate (+x = front). */
export const boxerrobe: SkinPart = {
  id: 'boxerrobe', anchor: 'body', swatch: SATIN, clipToBody: true, swing: TAILS,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const p = swingPath(ctx, f, [0, 6], [0, 42], TAILS, f.facing);
    for (const s of [-1, 1]) { ctx.beginPath(); p.moveTo(s * 24, 0); p.quadraticCurveTo(s * 39, 16, s * 41, 40); p.quadraticCurveTo(s * 32, 43, s * 18, 41); p.lineTo(s * 10, 10); ctx.closePath(); fillStroke(ctx, SATIN, SATIN_EDGE); }
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    const e = facingEdges(edgesAt(f, 0, 27), f.facing);
    for (const [s, w] of [[-1, e.left], [1, e.right]]) {
      ctx.beginPath(); ctx.moveTo(w + s * 14, -6); ctx.lineTo(3 + s * 15, -5); ctx.lineTo(3, 25); ctx.lineTo(3 + s * 4, 44); ctx.lineTo(w + s * 14, 44); ctx.closePath(); fillStroke(ctx, SATIN, SATIN_EDGE);
      ctx.beginPath(); ctx.moveTo(3 + s * 13, -6); ctx.lineTo(3 + s * 21, -6); ctx.quadraticCurveTo(3 + s * 17, 12, 3 + s * 3, 27); ctx.lineTo(3 - s, 23); ctx.quadraticCurveTo(3 + s * 9, 10, 3 + s * 13, -6); ctx.closePath(); fillStroke(ctx, GOLD, GOLD_EDGE);
      ctx.strokeStyle = SHINE; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(3 + s * 24, 4); ctx.quadraticCurveTo(3 + s * 23, 12, 3 + s * 18, 18); ctx.stroke(); ctx.lineWidth = 1.5;
    }
    ctx.fillStyle = STRAP; ctx.strokeStyle = '#100d10'; wrapBand(ctx, f, 24, 33, 40);
    for (const x of [-17, 23]) { ctx.beginPath(); ctx.roundRect(x - 4.5, 24.5, 9, 8, 2); fillStroke(ctx, GOLD, GOLD_EDGE); }
    ctx.beginPath(); ctx.ellipse(3, 28.5, 11, 9, 0, 0, Math.PI * 2); fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.4 : 5.6; ctx.lineTo(3 + Math.cos(a) * r, 28.8 + Math.sin(a) * r); }
    ctx.closePath(); ctx.lineWidth = 1; fillStroke(ctx, '#ffffff', GOLD_EDGE);
    ctx.restore();
  },
};
