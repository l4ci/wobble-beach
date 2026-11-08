import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawBunny(ctx: CanvasRenderingContext2D, g: GimmickOf<'bunny'>): void {
  const walk = Math.sin(g.t * 0.12);
  ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 5, 22, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e2d9cb';
  for (const x of [-9, 10]) { ctx.beginPath(); ctx.ellipse(x + walk * (x < 0 ? 2 : -2), 3, 7, 3, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#f4eee4'; ctx.beginPath(); ctx.ellipse(-3, -7, 16, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-19, -8, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(13, -15, 9, 8, 0, 0, Math.PI * 2); ctx.fill();
  for (const [x, angle] of [[8, -0.2], [15, 0.15]]) {
    ctx.fillStyle = '#f4eee4'; ctx.beginPath(); ctx.ellipse(x, -28, 3.6, 11, angle, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e7b7b1'; ctx.beginPath(); ctx.ellipse(x, -29, 1.6, 7, angle, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#514944'; ctx.beginPath(); ctx.arc(16, -17, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ca9993'; ctx.beginPath(); ctx.arc(22, -13, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.restore(); return;
}
