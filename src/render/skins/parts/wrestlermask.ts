import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, eyeOpening, inFaceFrame, maskInside, maskOpening, mouthEdge } from './helmet-face';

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
