import type { PartFrame } from '../types';

/**
 * Rahmen eines Kopfscheitel- oder Haar-Teils ohne `save`: Anker, Kopfachsen (`bodyScale`, sonst skalar), Neigung, dann der
 * Spiegel über die Blickrichtung (+x = vorne), wenn `directed`. Skalare Frames behalten die alte Abbildung.
 */
export function hatTransform(ctx: CanvasRenderingContext2D, f: PartFrame, directed: boolean): void {
  ctx.translate(f.x, f.y); ctx.scale(f.bodyScale?.x ?? f.scale, f.bodyScale?.y ?? f.scale); ctx.rotate(f.rot);
  if (directed) ctx.scale(f.facing, 1);
}

/** Gemeinsamer Rahmen der Hüte: `save`, `hatTransform`, Linienstil. */
export function beginHat(ctx: CanvasRenderingContext2D, f: PartFrame, directed: boolean, lineWidth = 2.2): void {
  ctx.save(); hatTransform(ctx, f, directed);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lineWidth;
}

/** Füllt und umrandet den aktuellen Pfad. */
export function fillStroke(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, edge: string): void {
  ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.fill(); ctx.stroke();
}
