import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawFish(ctx: CanvasRenderingContext2D, g: GimmickOf<'fish'>, { far }: SeaEnv): void {
  if (far) return;
  ctx.beginPath(); ctx.rect(g.x - 100, g.y - 120, 200, 120); ctx.clip();   // the jump breaks the surface
  const p = Math.min(1, g.t / 60), h = Math.sin(p * Math.PI) * 55;
  ctx.translate(g.x + (p - 0.5) * 50, g.y - h); ctx.rotate((p - 0.5) * 2.4);
  ctx.fillStyle = '#5fd0ff'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-22, -7); ctx.lineTo(-22, 7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(7, -2, 1.5, 0, Math.PI * 2); ctx.fill();
  return;
}
