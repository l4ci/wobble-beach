import type { PartFrame } from '../types';

/**
 * Frame of a crown or hair part without `save`: anchor, head axes (`bodyScale`, otherwise scalar), tilt, then the
 * mirror via the view direction (+x = front) if `directed`. Scalar frames keep the old mapping.
 */
export function hatTransform(ctx: CanvasRenderingContext2D, f: PartFrame, directed: boolean): void {
  ctx.translate(f.x, f.y); ctx.scale(f.bodyScale?.x ?? f.scale, f.bodyScale?.y ?? f.scale); ctx.rotate(f.rot);
  if (directed) ctx.scale(f.facing, 1);
}

/** Shared frame of the hats: `save`, `hatTransform`, line style. */
export function beginHat(ctx: CanvasRenderingContext2D, f: PartFrame, directed: boolean, lineWidth = 2.2): void {
  ctx.save(); hatTransform(ctx, f, directed);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lineWidth;
}

/** Fills and strokes the current path. */
export function fillStroke(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, edge: string): void {
  ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.fill(); ctx.stroke();
}
