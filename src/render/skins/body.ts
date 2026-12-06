import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP } from '../../config/constants';
import { bodyFlanks } from './body-contour';
import type { BlobGeom } from './geometry';
import type { HeadShape } from './types';

/** Body outline in blob coordinates (origin at the foot point): belly arc, waist, head via headShape. */
export function buildBodyPath(ctx: CanvasRenderingContext2D, g: BlobGeom, headShape: HeadShape): void {
  const { ux, uy } = g;
  const [left, right] = bodyFlanks(g);
  ctx.beginPath();
  ctx.arc(0, -BLOB_LOW_Y, BLOB_R_LOW, -0.3, Math.PI + 0.3);
  ctx.quadraticCurveTo(left[1].x, left[1].y, left[2].x, left[2].y);
  headShape.arc(ctx, ux, uy, BLOB_R_UP);
  ctx.quadraticCurveTo(right[1].x, right[1].y, right[2].x, right[2].y);
  ctx.closePath();
}
