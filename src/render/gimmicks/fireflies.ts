import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawFireflies(ctx: CanvasRenderingContext2D, g: GimmickOf<'fireflies'>): void {
  ctx.translate(g.x, g.y);
  const fade = Math.max(0, Math.min(1, g.t / 90, (1200 - g.t) / 90));
  for (let i = 0; i < 13; i++) {
    const x = Math.sin(i * 2.4) * 37 + Math.sin(g.t * 0.008 + i) * 6;
    const y = Math.cos(i * 1.7) * 19 + Math.sin(g.t * 0.012 + i * 2) * 4;
    ctx.globalAlpha = fade * (0.45 + 0.2 * Math.sin(g.t * 0.015 + i));
    ctx.fillStyle = '#e5eaa0'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = fade * 0.85; ctx.fillStyle = '#fff5b3'; ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill();
  }
  return;
}
