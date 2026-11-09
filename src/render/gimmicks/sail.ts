import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawSail(ctx: CanvasRenderingContext2D, g: GimmickOf<'sail'>, { far }: SeaEnv): void {
  if (far) return;
  ctx.translate(g.x, g.y + Math.sin(g.t * 0.05) * 2); ctx.scale(g.dir * g.size, g.size); ctx.rotate(Math.sin(g.t * 0.05) * 0.05);
  ctx.fillStyle = g.hull; ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(26, 0); ctx.lineTo(18, 10); ctx.lineTo(-20, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#4a2a12'; ctx.fillRect(-1, -34, 2, 34);
  ctx.fillStyle = g.sail; ctx.beginPath(); ctx.moveTo(1, -34); ctx.lineTo(22, -4); ctx.lineTo(1, -4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = g.sail === '#ffffff' ? '#ff5a5a' : '#ffffff'; ctx.beginPath(); ctx.moveTo(-1, -30); ctx.lineTo(-16, -6); ctx.lineTo(-1, -6); ctx.closePath(); ctx.fill();
  return;
}
