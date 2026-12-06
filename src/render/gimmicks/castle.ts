import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SandEnv } from './types';

export function drawCastle(ctx: CanvasRenderingContext2D, g: GimmickOf<'castle'>, { frame }: SandEnv): void {
  const f = Math.min(1, g.fall / 30), k = 1 - f * 0.85;   // collapsed: flat
  ctx.save(); ctx.translate(g.x, g.y);
  ctx.globalAlpha = g.t > 60 * 50 - 60 ? Math.max(0, (60 * 50 - g.t) / 60) : 1;
  ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 2, 40, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9b36a';
  ctx.fillRect(-34, -14 * k, 68, 14 * k);                                     // wall
  for (const tx of [-24, 24]) { ctx.fillRect(tx - 10, -34 * k, 20, 34 * k); for (let i = 0; i < 3; i++) ctx.fillRect(tx - 10 + i * 8, -40 * k, 4, 6 * k); }   // towers with battlements
  ctx.fillRect(-8, -26 * k, 16, 26 * k);
  ctx.fillStyle = '#b8903f'; ctx.fillRect(-3, -10 * k, 6, 10 * k);           // gate
  ctx.strokeStyle = 'rgba(120,80,20,.35)'; ctx.lineWidth = 1; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-34, -3 - i * 3 * k); ctx.lineTo(34, -3 - i * 3 * k); ctx.stroke(); }
  if (f < 1) { ctx.strokeStyle = '#5a4634'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -26 * k); ctx.lineTo(0, -40 * k); ctx.stroke(); ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(0, -40 * k); ctx.lineTo(8 + Math.sin(frame * 0.1) * 2, -37 * k); ctx.lineTo(0, -34 * k); ctx.closePath(); ctx.fill(); }
  ctx.restore(); return;
}
