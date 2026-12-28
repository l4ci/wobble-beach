import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, inFaceFrame } from './helmet-face';
import { squadColors } from './squad-colors';

const INSIDE = '#2b3138', GLASS = '#a9dcf2', GLASS_EDGE = '#3f7f9e';

type Ctx = CanvasRenderingContext2D;

/** Round opening in the face frame, from above the brows to below the mouth. */
function opening(ctx: Ctx): void {
  ctx.moveTo(0, -13.5); ctx.bezierCurveTo(13, -13.5, 17.5, -9, 17.5, 3); ctx.bezierCurveTo(17.5, 17, 11, 23.5, 0, 23.5);
  ctx.bezierCurveTo(-11, 23.5, -17.5, 17, -17.5, 3); ctx.bezierCurveTo(-17.5, -9, -13, -13.5, 0, -13.5); ctx.closePath();
}
/** Smooth round shell in the hat frame. */
function shell(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-26, 41); ctx.bezierCurveTo(-37, 24, -38, -20, 0, -20); ctx.bezierCurveTo(37, -20, 37, 22, 27, 40); ctx.quadraticCurveTo(2, 52, -26, 41); ctx.closePath();
}

/** Plain round helmet in the colour of the wobble with a white rim round the face and a short clear visor pushed up on the forehead (+x = front). */
export const squadhelmet: SkinPart = {
  id: 'squadhelmet', anchor: 'head-top', swatch: '#ffffff',
  drawBehind(ctx, f) {
    beginHat(ctx, f, true); shell(ctx); ctx.fillStyle = INSIDE; ctx.fill(); ctx.restore();
    inFaceFrame(ctx, f, c => { c.fillStyle = INSIDE; c.beginPath(); opening(c); c.fill(); });
  },
  draw(ctx, f) {
    const { fill, edge, trim, trimEdge } = squadColors(f);
    beginHelmet(ctx, f, opening, 1.8);
    shell(ctx); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(-24, 6); ctx.quadraticCurveTo(-22, -9, -9, -14); ctx.strokeStyle = f.palette.patch; ctx.lineWidth = 3; ctx.stroke();
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(-18, 24, 5, 0, Math.PI * 2); fillStroke(ctx, trim, trimEdge);
    ctx.restore();
    // rim and visor in the face frame, so they stay round the face in every pose
    ctx.save(); clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round';
      c.beginPath(); opening(c); c.strokeStyle = trimEdge; c.lineWidth = 8.4; c.stroke();
      c.beginPath(); opening(c); c.strokeStyle = trim; c.lineWidth = 5.8; c.stroke();
      c.beginPath(); c.moveTo(-15, -13.8); c.bezierCurveTo(-13, -25, 13, -26, 18, -14.8); c.bezierCurveTo(8, -18.4, -6, -18, -15, -13.8); c.closePath(); c.lineWidth = 1.4; fillStroke(c, GLASS, GLASS_EDGE);
      c.beginPath(); c.moveTo(3, -20.6); c.quadraticCurveTo(8, -20.4, 11.5, -18.4); c.strokeStyle = '#ffffff'; c.lineCap = 'round'; c.lineWidth = 1.6; c.stroke();
    });
    ctx.restore();
  },
};
