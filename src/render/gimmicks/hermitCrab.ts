import type { GimmickOf } from '../../fx/gimmicks/types';
import { drawShell } from '../shells';

/** Shell stays put while the crab retracts, waits, then cautiously peeks out. */
export function drawHermitCrab(ctx: CanvasRenderingContext2D, g: GimmickOf<'hermitCrab'>): void {
  const out = g.hiding === 0 ? 1 : g.hiding < 12 ? 1 - g.hiding / 12 : Math.max(0, (g.hiding - 110) / 70);
  ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  ctx.globalAlpha = Math.min(1, Math.max(0, (3000 - g.t) / 60));
  ctx.fillStyle = 'rgba(99,63,33,.16)'; ctx.beginPath(); ctx.ellipse(0, 2, 17, 3, 0, 0, Math.PI * 2); ctx.fill();
  if (out > 0) {
    ctx.save(); ctx.translate(4 + 4 * out, 0); ctx.scale(out, out);
    ctx.strokeStyle = '#a66348'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    const step = g.hiding ? 0 : Math.sin(g.t * .16) * 1.5;
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(i * 2 - 4, -2); ctx.lineTo(i * 3 - 7 + side * step, 2 + side * 1.5); ctx.stroke();
    }
    ctx.fillStyle = '#dd9970'; ctx.beginPath(); ctx.ellipse(0, -4, 7, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#edb08a'; ctx.beginPath(); ctx.ellipse(7, -3, 4, 2.7, -.3, 0, Math.PI * 2); ctx.fill();
    for (const x of [2, 6]) {
      ctx.beginPath(); ctx.moveTo(x, -5); ctx.lineTo(x + 1, -11); ctx.stroke();
      ctx.fillStyle = '#513c39'; ctx.beginPath(); ctx.arc(x + 1, -11, 1.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  drawShell(ctx, { x: -5, y: -6, shape: 'spiral', color: '#f5dfbb', size: 1.3, angle: -.15 });
  ctx.restore();
}
