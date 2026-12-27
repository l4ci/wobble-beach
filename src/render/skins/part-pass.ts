import { buildBodyPath } from './body';
import type { BlobGeom } from './geometry';
import type { HeadShape, PartFrame, SkinPart } from './types';

/** Rear cloth precedes the body; the existing front anchor order stays unchanged. */
export const PART_ORDER = ['hair', 'head-top', 'body', 'neck', 'mouth', 'eye-line'] as const;
export interface PartBody { g: BlobGeom; shape: HeadShape; x: number; y: number }

/** Shared game/preview/sheet passes. Body clipping is opt-in, front pass only (the rear pass lies under the body fill, so a
 * clip there would hide all of it: a fin or tail sticks out behind the silhouette), and cannot escape this call.
 * `drawOver` follows once the clip is gone: arms and feet cross the body outline. */
export function drawPartPass(ctx: CanvasRenderingContext2D, part: SkinPart, frame: PartFrame,
  pass: 'behind' | 'front', body?: PartBody): void {
  const draw = pass === 'behind' ? part.drawBehind : part.draw;
  if (!draw) return;
  if (pass === 'behind' || !part.clipToBody || !body) { draw(ctx, frame); return; }
  ctx.save();
  ctx.save();
  ctx.translate(body.x, body.y); ctx.scale(body.g.sx * body.g.shr, body.g.sy * body.g.shr);
  buildBodyPath(ctx, body.g, body.shape);
  ctx.restore();
  ctx.clip();
  draw(ctx, frame);
  ctx.restore();
  part.drawOver?.(ctx, frame);
}
