import type { PartFrame } from '../types';

/** Gemeinsamer Rahmen der Hüte: Kopfscheitel-Anker, Neigung, Stauchung. `directed` spiegelt zusätzlich über die Blickrichtung (+x = vorne). */
export function beginHat(ctx: CanvasRenderingContext2D, f: PartFrame, directed: boolean, lineWidth = 2.2): void {
  ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * (directed ? f.facing : 1), f.scale);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lineWidth;
}

/** Füllt und umrandet den aktuellen Pfad. */
export function fillStroke(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, edge: string): void {
  ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.fill(); ctx.stroke();
}
