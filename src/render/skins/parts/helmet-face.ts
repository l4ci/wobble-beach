import type { PartFrame } from '../types';
import { hatTransform } from './hat';

/** Eye line in the hat frame (crown = origin, +x = front), as `anchorFrames` places it. */
const EYE_X = 9, EYE_Y = 21;

type Path = (ctx: CanvasRenderingContext2D) => void;

/**
 * Runs `draw` in the face's own frame: origin between the eyes, +x = front, the face's even scale. The face keeps its
 * proportions while the head is squashed or stretched, so an opening drawn here stays around it in every pose.
 */
export function inFaceFrame(ctx: CanvasRenderingContext2D, f: PartFrame, draw: Path): void {
  const sx = f.bodyScale?.x ?? f.scale, sy = f.bodyScale?.y ?? f.scale;
  ctx.save();
  ctx.translate(f.x + f.facing * EYE_X * sx, f.y + EYE_Y * sy); ctx.rotate(f.rot); ctx.scale(f.facing * f.scale, f.scale);
  draw(ctx);
  ctx.restore();
}

/** Keeps everything drawn until the caller's `restore` outside `opening` (face frame, one closed path). */
export function clipOutsideFace(ctx: CanvasRenderingContext2D, f: PartFrame, opening: Path): void {
  ctx.beginPath();
  inFaceFrame(ctx, f, c => { c.rect(-200, -200, 400, 400); opening(c); });
  ctx.clip('evenodd');
}

/** `beginHat` for a helmet around the face: the drawing stays outside `opening`. */
export function beginHelmet(ctx: CanvasRenderingContext2D, f: PartFrame, opening: Path, lineWidth: number): void {
  ctx.save();
  clipOutsideFace(ctx, f, opening);
  hatTransform(ctx, f, true);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lineWidth;
}

/** Closed path through `right` (Bezier steps down the +x side) and its mirror image back up. */
function mirrored(ctx: CanvasRenderingContext2D, x0: number, y0: number, right: readonly number[][]): void {
  ctx.moveTo(x0, y0); for (const [a, b, c, d, x, y] of right) ctx.bezierCurveTo(a, b, c, d, x, y);
  for (let i = right.length - 1; i >= 0; i--) {
    const [a, b, c, d] = right[i], [x, y] = i ? right[i - 1].slice(4) : [x0, y0];
    if (i === right.length - 1) ctx.lineTo(-right[i][4], right[i][5]);
    ctx.bezierCurveTo(-c, d, -a, b, -x, y);
  }
  ctx.closePath();
}

/** Opening of an animal mask in the face frame: a round hole for each eye with its brow and a smooth bridge between them, wide enough for a single eye too. */
export function eyeOpening(ctx: CanvasRenderingContext2D): void {
  mirrored(ctx, 0, -9.7, [[2.2, -9.7, 4, -11.4, 8, -11.4], [13.6, -11.4, 16.6, -8.4, 16.6, -2], [16.6, 5, 13, 8.6, 8, 8.6], [5, 8.6, 3, 6.4, 0, 6.4]]);
}

/** Room for the mouth below the eyes, open to the bottom: the hood stretches with the body, the face does not. */
function mouthOpening(ctx: CanvasRenderingContext2D): void {
  mirrored(ctx, 0, 10.7, [[5, 10.7, 7, 10.7, 7.4, 10.7], [9.2, 10.7, 9.8, 12, 10.6, 14], [12.5, 18, 18, 21.5, 26, 23], [27, 40, 28, 55, 30, 70]]);
}

/** Everything an animal mask leaves free: eyes and mouth. */
export const maskOpening: Path = ctx => { eyeOpening(ctx); mouthOpening(ctx); };

/** Outline of the `hood` round the mouth, only where the hood reaches it. */
export function mouthEdge(ctx: CanvasRenderingContext2D, f: PartFrame, edge: string, hood: Path): void {
  ctx.save(); clipOutsideFace(ctx, f, maskOpening);
  ctx.save(); hatTransform(ctx, f, true); hood(ctx); ctx.restore(); ctx.clip();
  inFaceFrame(ctx, f, c => { c.beginPath(); mouthOpening(c); c.strokeStyle = edge; c.lineWidth = 3.6; c.stroke(); });
  ctx.restore();
}

/** Behind the body: the front hole reaches past the edge of the head, so the inside of the `hood` shows there, not the sky. */
export function maskInside(ctx: CanvasRenderingContext2D, f: PartFrame, fill: string, hood: Path): void {
  ctx.save(); hatTransform(ctx, f, true); hood(ctx); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
  inFaceFrame(ctx, f, c => { c.beginPath(); eyeOpening(c); c.fillStyle = c.strokeStyle = fill; c.lineWidth = 1; c.fill(); c.stroke(); });
}
