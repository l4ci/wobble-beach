import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { beginHelmet, clipOutsideFace, inFaceFrame } from './helmet-face';

/** Upright feather plume: the quills are stiff at the base, so a bit less than medium (#2302). */
const STRENGTH = 0.8;
const FILL = '#9aa5b1', EDGE = '#46505c', PLUME = '#c8323c', PLUME_EDGE = '#6e1520', INSIDE = '#2b3138';

type Ctx = CanvasRenderingContext2D;

/** Edge of the face opening in the face frame, from chin tip to chin tip: arch above the brows, cheeks curving in below the mouth. */
function rim(ctx: Ctx): void {
  ctx.moveTo(-10, 25); ctx.quadraticCurveTo(-17, 19, -17, 10); ctx.lineTo(-17, -6); ctx.quadraticCurveTo(-17, -14, -8, -14);
  ctx.lineTo(8, -14); ctx.quadraticCurveTo(17, -14, 17, -6); ctx.lineTo(17, 10); ctx.quadraticCurveTo(17, 19, 10, 25);
}
/** Face opening, open at the chin. */
function opening(ctx: Ctx): void { rim(ctx); ctx.lineTo(10, 60); ctx.lineTo(-10, 60); ctx.closePath(); }

/** Bell from the crown to the neck guard at the back; the opening cuts the face out of it. */
function bell(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-34, 47); ctx.quadraticCurveTo(-28, 40, -28, 30); ctx.lineTo(-29, 2);
  ctx.bezierCurveTo(-29, -16, -15, -24, -1, -24); ctx.bezierCurveTo(14, -24, 28, -16, 28, 2); ctx.lineTo(28, 14);
  ctx.lineTo(4, 14); ctx.lineTo(0, 45.5); ctx.quadraticCurveTo(-17, 50, -34, 47); ctx.closePath();
}

/**
 * Steel knight helmet with raised visor and plume, in three-quarter view: the bell encloses the head, cheek plates reach
 * down beside the face on both sides (front = +x on side 0, −x on side 1 via `PartFrame.facing`), the neck guard flares at
 * the back. Eyes, brows and mouth stay clear.
 */
export const knighthelmet: SkinPart = {
  id: 'knighthelmet',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  /** Dark inside of the helmet, seen between the head and the front cheek plate. */
  drawBehind(ctx, f) {
    beginHat(ctx, f, true);
    ctx.fillStyle = INSIDE;
    bell(ctx); ctx.fill();
    ctx.restore();
    inFaceFrame(ctx, f, c => { c.fillStyle = INSIDE; c.beginPath(); rim(c); c.closePath(); c.fill(); });
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHelmet(ctx, f, opening, 1.8);
    // plume on the crown, blown back
    for (const a of [-0.75, -0.4, -0.05]) {
      ctx.save(); ctx.translate(-2, -22); ctx.rotate(a);
      // each feather bends along its own axis above the quill (a rotation keeps the frame's x sign)
      const p = swingPath(ctx, f, [0, -3], [0, -11], STRENGTH, f.facing as 1 | -1);
      ctx.beginPath(); p.moveTo(0, 0); p.bezierCurveTo(-7, -5, -5, -16, 0, -19); p.bezierCurveTo(5, -16, 7, -5, 0, 0); ctx.closePath();
      fillStroke(ctx, PLUME, PLUME_EDGE);
      ctx.beginPath(); p.moveTo(0, -2); p.lineTo(0, -16); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    // front cheek plate: in the face frame, so it stays beside the face when the head is stretched
    ctx.save();
    clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => {
      c.lineJoin = 'round'; c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(14, -14); c.lineTo(22, -10); c.quadraticCurveTo(25.5, 6, 23, 17); c.quadraticCurveTo(20, 26, 10, 28);
      c.lineTo(10, 10); c.closePath(); fillStroke(c, fill, edge);
    });
    ctx.restore();
    beginHelmet(ctx, f, opening, 1.8);
    bell(ctx); fillStroke(ctx, fill, edge);
    // comb
    ctx.beginPath(); ctx.moveTo(-1, -24); ctx.quadraticCurveTo(-6, -18, -8, -8); ctx.stroke();
    // overlapping plates of the neck guard
    ctx.beginPath(); ctx.moveTo(-28, 26); ctx.quadraticCurveTo(-20, 30, -13, 29); ctx.moveTo(-29, 36); ctx.quadraticCurveTo(-19, 40, -9, 38); ctx.stroke();
    // raised visor: hinged at the temple, tipped up over the brow, with eye slits
    ctx.beginPath(); ctx.moveTo(-14, 8); ctx.lineTo(-10, -9); ctx.quadraticCurveTo(10, -21, 34, -13); ctx.lineTo(33, 0);
    ctx.quadraticCurveTo(12, -5, -8, 10); ctx.closePath(); fillStroke(ctx, fill, edge);
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-2, -6); ctx.quadraticCurveTo(6, -10, 13, -10.5); ctx.moveTo(18, -10.5); ctx.quadraticCurveTo(24, -10, 29, -8.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(-12, 9, 3, 0, Math.PI * 2); ctx.lineWidth = 1.6; fillStroke(ctx, fill, edge);
    ctx.restore();
    // rim of the opening
    ctx.save();
    clipOutsideFace(ctx, f, opening);
    inFaceFrame(ctx, f, c => { c.beginPath(); rim(c); c.strokeStyle = edge; c.lineWidth = 3.6; c.lineJoin = 'round'; c.stroke(); });
    ctx.restore();
  },
};
