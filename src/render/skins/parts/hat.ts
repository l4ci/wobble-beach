import { applyBodyTransform } from '../body-transform';
import type { PartFrame } from '../types';

/**
 * Frame of a crown or hair part without `save`: the body transform (anchor, head axes, tilt), then the
 * mirror via the view direction (+x = front) if `directed`.
 */
export function hatTransform(ctx: CanvasRenderingContext2D, f: PartFrame, directed: boolean): void {
  applyBodyTransform(ctx, f);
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
