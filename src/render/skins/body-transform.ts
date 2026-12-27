import type { PartFrame } from './types';

/** T(anchor) · S(body axes) · R(local tilt). Scalar handframes keep their old mapping. */
export function applyBodyTransform(ctx: CanvasRenderingContext2D, f: PartFrame): void {
  ctx.translate(f.x, f.y);
  ctx.scale(f.bodyScale?.x ?? f.scale, f.bodyScale?.y ?? f.scale);
  ctx.rotate(f.rot);
}

/** Same mapping for sheet bounds; never rotate already stretched coordinates. */
export function bodyTransformPoint(f: PartFrame, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  return {
    x: f.x + (f.bodyScale?.x ?? f.scale) * (c * x - s * y),
    y: f.y + (f.bodyScale?.y ?? f.scale) * (s * x + c * y),
  };
}

/** Shared frame of the animal bodies: `save`, body transform, +x = front, round lines of the costume heads (1.8 px). */
export function beginBody(ctx: CanvasRenderingContext2D, f: PartFrame): void {
  ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.8;
}
