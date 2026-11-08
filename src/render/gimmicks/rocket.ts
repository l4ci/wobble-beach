import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SkyEnv } from './types';

export function drawRocket(ctx: CanvasRenderingContext2D, g: GimmickOf<'rocket'>, { rng }: SkyEnv): void {
  for (const q of g.trail) { ctx.fillStyle = `rgba(230,230,230,${0.5 * (1 - q.t / 50)})`; ctx.beginPath(); ctx.arc(q.x, q.y, 3 + q.t * 0.25, 0, Math.PI * 2); ctx.fill(); }
  ctx.translate(g.x, g.y); ctx.rotate(Math.atan2(g.vy, g.v * g.dir));
  ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-26 - rng.next() * 8, -4); ctx.lineTo(-26 - rng.next() * 8, 4); ctx.closePath(); ctx.fill(); // Flamme
  ctx.fillStyle = '#f3f3f3'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(4, -5); ctx.lineTo(-14, -5); ctx.lineTo(-14, 5); ctx.lineTo(4, 5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(6, -5); ctx.lineTo(6, 5); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-16, -11); ctx.lineTo(-14, -5); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(-16, 11); ctx.lineTo(-14, 5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
  return;
}
