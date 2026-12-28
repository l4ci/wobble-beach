import { beginBody } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, facingEdges, wrapBand } from '../wrap-band';
import { fillStroke } from './hat';
import { beginHelmet, eyeOpening, inFaceFrame, clipOutsideFace, maskInside, maskOpening, mouthEdge } from './helmet-face';

const GREEN = '#1f9e6e', EDGE = '#0c4a35', SUN = '#ffb52e', SUN_EDGE = '#9a5a00', PINK = '#f0508c', SHINE = '#ffd9e8', PINK_EDGE = '#8c1c4a';

type Ctx = CanvasRenderingContext2D;

const hood = (ctx: Ctx): void => {
  ctx.beginPath(); ctx.moveTo(-27, 30); ctx.bezierCurveTo(-32, 2, -20, -10, 0, -10); ctx.bezierCurveTo(20, -10, 32, 1, 29, 28); ctx.quadraticCurveTo(27, 40, 14, 40); ctx.lineTo(-12, 41); ctx.quadraticCurveTo(-25, 41, -27, 30); ctx.closePath();
};

/** Wrestler's mask: green cloth, a pink crest over the crown and yellow rays round the eyes, laced at the back. Eyes and mouth stay free (+x = front). */
export const wrestlermask: SkinPart = {
  id: 'wrestlermask', anchor: 'head-top', swatch: GREEN,
  drawBehind(ctx, f) { maskInside(ctx, f, EDGE, hood); },
  draw(ctx, f) {
    beginHelmet(ctx, f, maskOpening, 1.8);
    hood(ctx); fillStroke(ctx, GREEN, EDGE);
    ctx.save(); hood(ctx); ctx.clip();
    ctx.beginPath(); ctx.moveTo(-10, -12); ctx.lineTo(22, -12); ctx.lineTo(9, 8); ctx.closePath(); ctx.lineWidth = 1.4; fillStroke(ctx, PINK, PINK_EDGE);
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1.6; for (const y of [6, 13, 20, 27]) { ctx.beginPath(); ctx.moveTo(-28, y); ctx.lineTo(-19, y + 5); ctx.moveTo(-19, y); ctx.lineTo(-28, y + 5); ctx.stroke(); }
    ctx.restore(); hood(ctx); ctx.strokeStyle = EDGE; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    // rays in the face frame, so they stay round the eyes in every pose
    ctx.save(); clipOutsideFace(ctx, f, maskOpening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round'; c.beginPath();
      for (const s of [-1, 1]) { c.moveTo(s * 5, -10); c.lineTo(s * 13, -19); c.lineTo(s * 14.5, -11); c.lineTo(s * 23, -11); c.lineTo(s * 17.5, -4); c.lineTo(s * 22, 3); c.lineTo(s * 15, 5); c.lineTo(s * 14, 12); c.lineTo(s * 6, 8); c.closePath(); }
      c.lineWidth = 1.4; fillStroke(c, SUN, SUN_EDGE);
      c.beginPath(); eyeOpening(c); c.strokeStyle = SUN_EDGE; c.lineWidth = 2.6; c.stroke();
    });
    ctx.restore();
    mouthEdge(ctx, f, EDGE, hood);
  },
};

/** Swing strength of the short cape. */
const CAPE = 0.8;

/** Short cape over the shoulders and shiny trunks with a wide waistband; the chest stays bare (+x = front). */
export const wrestleroutfit: SkinPart = {
  id: 'wrestleroutfit', anchor: 'body', swatch: PINK, clipToBody: true, swing: CAPE,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const p = swingPath(ctx, f, [0, -4], [0, 24], CAPE, f.facing);
    ctx.beginPath(); p.moveTo(-22, -8); p.quadraticCurveTo(-38, 6, -41, 25); p.lineTo(-30, 22); p.lineTo(-18, 27); p.lineTo(18, 27); p.lineTo(30, 22); p.lineTo(41, 25); p.quadraticCurveTo(38, 6, 22, -8); ctx.closePath(); fillStroke(ctx, GREEN, EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f); ctx.lineWidth = 1.5;
    const e = facingEdges(edgesAt(f, 0, 27), f.facing);
    // cape over the shoulders, closed with a round clasp
    for (const [s, w] of [[-1, e.left], [1, e.right]]) { ctx.beginPath(); ctx.moveTo(w + s * 12, -6); ctx.quadraticCurveTo(s * 18, -3, 3, -1); ctx.lineTo(3 + s * 2, 7); ctx.quadraticCurveTo(s * 18, 7, w + s * 12, 14); ctx.closePath(); fillStroke(ctx, GREEN, EDGE); }
    ctx.beginPath(); ctx.arc(3, 3.5, 4.2, 0, Math.PI * 2); fillStroke(ctx, SUN, SUN_EDGE);
    // trunks
    ctx.beginPath(); ctx.moveTo(-41, 22); ctx.lineTo(41, 22); ctx.lineTo(41, 33); ctx.quadraticCurveTo(18, 33, 9, 43); ctx.lineTo(-3, 43); ctx.quadraticCurveTo(-14, 33, -41, 33); ctx.closePath(); fillStroke(ctx, PINK, PINK_EDGE);
    ctx.strokeStyle = SHINE; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-24, 29); ctx.quadraticCurveTo(-14, 28, -7, 33); ctx.moveTo(18, 29); ctx.lineTo(25, 28.5); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.fillStyle = SUN; ctx.strokeStyle = SUN_EDGE; wrapBand(ctx, f, 19, 24.5, 40);
    ctx.restore();
  },
};
