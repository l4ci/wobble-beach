import type { BodyEdges } from './body-contour';
import type { PartFrame } from './types';

/** Silhouette anchors at a local height, or ±`halfWidth` in a scalar frame without edges (fit measurement). */
export function edgesAt(f: PartFrame, y: number, halfWidth: number): BodyEdges {
  return f.bodyEdgesAt?.(y) ?? { left: -halfWidth, right: halfWidth };
}

/** The same anchors in a context already mirrored by `scale(facing, 1)`. */
export function facingEdges(e: BodyEdges, facing: number): BodyEdges {
  return facing < 0 ? { left: -e.right, right: -e.left } : e;
}

/** Trace both silhouette anchors through a band. The outline covers the subpixel
 * chord error of half-pixel samples; buckles and other details keep their size.
 * The frame caches both sides per height, shared by overlapping pirate bands.
 * Scalar handframes retain the supplied neutral bounds without allocating edge pairs.
 */
export function wrapBand(ctx: CanvasRenderingContext2D, f: PartFrame, top: number, bottom: number, halfWidth: number): void {
  const topEdges = f.bodyEdgesAt?.(top), bottomEdges = f.bodyEdgesAt?.(bottom);
  ctx.beginPath();
  ctx.moveTo(topEdges?.left ?? -halfWidth, top); ctx.lineTo(topEdges?.right ?? halfWidth, top);
  for (let y = top + 0.5; y < bottom; y += 0.5) ctx.lineTo(f.bodyEdgesAt?.(y).right ?? halfWidth, y);
  ctx.lineTo(bottomEdges?.right ?? halfWidth, bottom); ctx.lineTo(bottomEdges?.left ?? -halfWidth, bottom);
  for (let y = bottom - 0.5; y > top; y -= 0.5) ctx.lineTo(f.bodyEdgesAt?.(y).left ?? -halfWidth, y);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}
