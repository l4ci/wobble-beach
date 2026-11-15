import type { PartFrame } from './types';

/** Side-view fur shares the mouth anchor, then leans forward with the face.
 * Call inside the part's save/restore pair; silhouette clipping is in drawPartPass. */
export function applyBeardFrame(ctx: CanvasRenderingContext2D, f: PartFrame): void {
  ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
  ctx.translate(1, 0); ctx.rotate(-0.12); ctx.scale(0.9, 1);
}
