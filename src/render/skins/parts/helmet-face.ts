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

/** Opening of an animal mask in the face frame: a round hole for each eye and a smooth bridge between them, wide enough for a single eye too. */
export function eyeOpening(ctx: CanvasRenderingContext2D): void {
  ctx.moveTo(-4.37, -7.66); ctx.ellipse(-8, 0, 8, 8.6, 0, -1.1, 1.1, true); ctx.quadraticCurveTo(0, 5.27, 4.37, 7.66);
  ctx.ellipse(8, 0, 8, 8.6, 0, Math.PI - 1.1, Math.PI + 1.1, true); ctx.quadraticCurveTo(0, -5.27, -4.37, -7.66); ctx.closePath();
}

/** Behind the body: the front hole reaches past the edge of the head, so the inside of the `hood` shows there, not the sky. */
export function maskInside(ctx: CanvasRenderingContext2D, f: PartFrame, fill: string, hood: Path): void {
  ctx.save(); hatTransform(ctx, f, true); hood(ctx); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
  inFaceFrame(ctx, f, c => { c.beginPath(); eyeOpening(c); c.fillStyle = c.strokeStyle = fill; c.lineWidth = 1; c.fill(); c.stroke(); });
}
