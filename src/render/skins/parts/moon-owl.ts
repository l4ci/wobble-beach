import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, eyeOpening, inFaceFrame, maskInside, maskOpening, mouthEdge } from './helmet-face';

const PLUM = '#6b5aa8', DARK = '#3a2f6e', EDGE = '#241b4a', LIGHT = '#9184cc', GOLD = '#ffd25a', GOLD_EDGE = '#8a6200', BEAK = '#ff9d2e';

type Ctx = CanvasRenderingContext2D;

const hood = (ctx: Ctx): void => {
  ctx.beginPath(); ctx.moveTo(-26, 30); ctx.quadraticCurveTo(-33, 8, -29, -15); ctx.quadraticCurveTo(-19, -5, -2, -6); ctx.quadraticCurveTo(15, -6, 27, -15);
  ctx.quadraticCurveTo(33, 8, 29, 28); ctx.quadraticCurveTo(22, 35, 9, 31); ctx.quadraticCurveTo(-10, 39, -26, 30); ctx.closePath();
};

/** Owl hood down to the cheeks: two feather tufts, large round eye discs and a small beak. Eyes and mouth stay free (+x = front). */
export const owlmask: SkinPart = {
  id: 'owlmask', anchor: 'head-top', swatch: PLUM,
  drawBehind(ctx, f) { maskInside(ctx, f, DARK, hood); },
  draw(ctx, f) {
    beginHelmet(ctx, f, maskOpening, 1.8);
    hood(ctx); fillStroke(ctx, PLUM, EDGE);
    // feather marks on the forehead
    ctx.strokeStyle = LIGHT; ctx.lineWidth = 1.6;
    for (const [x, y] of [[-19, 2], [-9, 0], [1, -1], [12, 0], [22, 1], [-23, 11]]) { ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.quadraticCurveTo(x, y + 4.5, x + 3, y); ctx.stroke(); }
    ctx.restore();
    mouthEdge(ctx, f, EDGE, hood);
    // discs and beak in the face frame, so they stay round the eyes in every pose
    ctx.save(); clipOutsideFace(ctx, f, maskOpening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round';
      for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 8.6, -2.4, 12, 13.4, 0, 0, Math.PI * 2); c.lineWidth = 1.5; fillStroke(c, GOLD, GOLD_EDGE); }
      c.beginPath(); eyeOpening(c); c.strokeStyle = GOLD_EDGE; c.lineWidth = 1.6; c.stroke();
    });
    ctx.restore();
    inFaceFrame(ctx, f, c => { c.lineJoin = 'round'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-2.9, 5.3); c.quadraticCurveTo(0, 4, 2.9, 5.3); c.lineTo(0, 10.2); c.closePath(); fillStroke(c, BEAK, GOLD_EDGE); });
  },
};
