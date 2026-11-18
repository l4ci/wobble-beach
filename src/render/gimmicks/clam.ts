import type { GimmickOf } from '../../fx/gimmicks/types';
import { CLAM_REACTION_TICKS } from '../../fx/gimmicks/clam';
import { drawShell } from '../shells';

export function drawClam(ctx: CanvasRenderingContext2D, g: GimmickOf<'clam'>): void {
  const open = g.opening ? Math.min(1, g.opening / 18, (CLAM_REACTION_TICKS - g.opening) / 18) : 0;
  ctx.save(); ctx.translate(g.x, g.y);
  ctx.globalAlpha = Math.min(1, Math.max(0, (60 * 50 - g.t) / 60));
  ctx.fillStyle = 'rgba(90,52,40,.18)'; ctx.beginPath(); ctx.ellipse(0, 3, 15, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(0, -4); ctx.scale(1, .35 + .9 * open);
  drawShell(ctx, { x: 0, y: 0, shape: 'fan', color: '#c6a1c6', size: 1.6, angle: 0 });
  ctx.restore();
  ctx.fillStyle = '#b184a9'; ctx.strokeStyle = '#795671'; ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.ellipse(0, -1, 13, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (open > 0) {
    ctx.fillStyle = '#744c72'; ctx.beginPath(); ctx.ellipse(0, -3 - 5 * open, 11, 6 * open, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e3b7d0'; ctx.beginPath(); ctx.ellipse(0, -2, 10, 3, 0, 0, Math.PI * 2); ctx.fill();
    if (g.pearl) {
      ctx.fillStyle = '#fff5e5'; ctx.beginPath(); ctx.ellipse(0, -3 - 4 * open, 4 * open, 4 * open, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-1.2 * open, -3 - 5 * open, 1.2 * open, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
