import type { PartFrame } from './types';

/** Trace both silhouette anchors through a band. The outline covers the subpixel
 * chord error of half-pixel samples; buckles and other details keep their size.
 * Scalar handframes retain the supplied neutral bounds for isolated fit probes.
 */
export function wrapBand(ctx: CanvasRenderingContext2D, f: PartFrame, top: number, bottom: number, halfWidth: number): void {
  const edge = (y: number) => f.bodyEdgesAt?.(y) ?? { left: -halfWidth, right: halfWidth };
  ctx.beginPath();
  ctx.moveTo(edge(top).left, top); ctx.lineTo(edge(top).right, top);
  for (let y = top + 0.5; y < bottom; y += 0.5) ctx.lineTo(edge(y).right, y);
  ctx.lineTo(edge(bottom).right, bottom); ctx.lineTo(edge(bottom).left, bottom);
  for (let y = bottom - 0.5; y > top; y -= 0.5) ctx.lineTo(edge(y).left, y);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}
