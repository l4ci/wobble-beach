import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP } from '../../config/constants';
import type { BlobGeom } from './geometry';
import type { HeadShape } from './types';

/** Körperumriss in Blob-Koordinaten (Ursprung Fußpunkt): Bauchbogen, Taille, Kopf über headShape. */
export function buildBodyPath(ctx: CanvasRenderingContext2D, g: BlobGeom, headShape: HeadShape): void {
  const { ux, uy, mx } = g;
  ctx.beginPath();
  ctx.arc(0, -BLOB_LOW_Y, BLOB_R_LOW, -0.3, Math.PI + 0.3);
  ctx.quadraticCurveTo(mx - 24, -52, ux - BLOB_R_UP * Math.cos(0.25), uy + BLOB_R_UP * Math.sin(0.25));
  headShape.arc(ctx, ux, uy, BLOB_R_UP);
  ctx.quadraticCurveTo(mx + 24, -52, BLOB_R_LOW * Math.cos(0.3), -BLOB_LOW_Y - BLOB_R_LOW * Math.sin(0.3));
  ctx.closePath();
}
