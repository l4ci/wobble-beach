import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawTurtle(ctx: CanvasRenderingContext2D, g: GimmickOf<'turtle'>): void {
  ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 7, 20, 4, 0, 0, Math.PI * 2); ctx.fill();
  const pad = Math.sin(g.t * 0.08) * 4;
  ctx.fillStyle = '#5f8f4a';             // flippers & head
  ctx.beginPath(); ctx.ellipse(-12, 4 + pad * 0.3, 7, 3, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(10, 4 - pad * 0.3, 7, 3, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(20, -1 + pad * 0.2, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(23, -2 + pad * 0.2, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3e6b2f'; ctx.beginPath(); ctx.ellipse(0, 0, 17, 10, 0, Math.PI, Math.PI * 2); ctx.fill();   // shell
  ctx.fillStyle = '#2f5223'; ctx.fillRect(-17, -1, 34, 3);
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
  for (const [hx, hy] of [[-7, -4], [0, -6], [7, -4]]) { ctx.beginPath(); ctx.arc(hx, hy, 3, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore(); return;
}
