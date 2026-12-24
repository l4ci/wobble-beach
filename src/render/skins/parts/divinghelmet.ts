import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { beginHelmet, inFaceFrame } from './helmet-face';

const FILL = '#c9963e', EDGE = '#6b4a14', SHINE = '#f3d58c', TINT_SHINE = '#fff8ee', GLASS = '#bfe3ef', INSIDE = '#2c3a42';

/** Window in the face frame: clear radius around eyes, brows and mouth; the frame ring lies outside it. */
const WIN_Y = 4, WIN_R = 19.8, RING_R = 23.6, RING_W = 7.6;

type Ctx = CanvasRenderingContext2D;

/** Round copper dome down to the neck. */
function dome(ctx: Ctx): void {
  ctx.beginPath(); ctx.moveTo(-25, 46); ctx.bezierCurveTo(-37, 36, -37, -1, -22, -14);
  ctx.bezierCurveTo(-12, -23, 12, -23, 22, -14); ctx.bezierCurveTo(36, -1, 36, 36, 25, 46);
  ctx.quadraticCurveTo(0, 51, -25, 46); ctx.closePath();
}

const circle = (ctx: Ctx, r: number): void => { ctx.moveTo(r, WIN_Y); ctx.arc(0, WIN_Y, r, 0, Math.PI * 2); ctx.closePath(); };

/**
 * Brass diving helmet in three-quarter view: the dome encloses the whole head, the face looks out of a large round window
 * at the front (+x on side 0, −x on side 1 via `PartFrame.facing`) in a bolted brass ring. Air valve on top, side
 * porthole at the back.
 */
export const divinghelmet: SkinPart = {
  id: 'divinghelmet',
  anchor: 'head-top', swatch: FILL,
  /** Dark inside of the helmet, seen between the head and the window ring. */
  drawBehind(ctx: Ctx, f: PartFrame) {
    beginHat(ctx, f, true);
    ctx.translate(0, 1);
    ctx.fillStyle = INSIDE;
    dome(ctx); ctx.fill();
    ctx.restore();
    inFaceFrame(ctx, f, c => { c.fillStyle = INSIDE; c.beginPath(); circle(c, RING_R); c.fill(); });
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE, shine = f.tint ? TINT_SHINE : SHINE;
    beginHelmet(ctx, f, c => circle(c, WIN_R), 1.8);
    ctx.translate(0, 1);
    // air valve on top, offset slightly back
    ctx.beginPath(); ctx.rect(-7, -28, 8, 9); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.rect(-10, -31, 14, 4); fillStroke(ctx, fill, edge);
    dome(ctx); fillStroke(ctx, fill, edge);
    // highlight at the top back
    ctx.strokeStyle = shine; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-27, 2); ctx.quadraticCurveTo(-24, -10, -13, -15); ctx.stroke();
    // side porthole at the back
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(-25, 19, 5, 0, Math.PI * 2); fillStroke(ctx, GLASS, edge);
    // neck collar
    ctx.beginPath(); ctx.moveTo(-28, 42); ctx.quadraticCurveTo(0, 48, 28, 42); ctx.lineTo(29, 47);
    ctx.quadraticCurveTo(0, 53, -29, 47); ctx.closePath(); fillStroke(ctx, fill, edge);
    ctx.restore();
    inFaceFrame(ctx, f, c => {
      // brass ring with bolts
      c.beginPath(); circle(c, RING_R); c.strokeStyle = edge; c.lineWidth = RING_W; c.stroke();
      c.strokeStyle = fill; c.lineWidth = RING_W - 3.2; c.stroke();
      c.fillStyle = shine;
      for (let k = 0; k < 8; k++) {
        const a = (k + 0.5) * Math.PI / 4;
        c.beginPath(); c.arc(Math.cos(a) * RING_R, WIN_Y + Math.sin(a) * RING_R, 1.5, 0, Math.PI * 2); c.fill();
      }
      // glint on the glass, below the rear eye and beside the mouth
      c.strokeStyle = '#ffffff'; c.lineWidth = 1.8; c.lineCap = 'round';
      c.beginPath(); c.arc(0, WIN_Y, 17, 2.35, 2.8); c.stroke();
    });
  },
};
