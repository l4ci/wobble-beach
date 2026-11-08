import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawRainbow(ctx: CanvasRenderingContext2D, g: GimmickOf<'rainbow'>): void {
  ctx.translate(g.x, g.y);
  ctx.globalAlpha = Math.max(0, Math.min(1, g.t / 60, (1200 - g.t) / 60));
  ctx.lineWidth = 4;
  for (let i = 0; i < 5; i++) { ctx.strokeStyle = ['#e87d78', '#f3b35f', '#f5d976', '#85b989', '#8aaee0'][i]; ctx.beginPath(); ctx.arc(0, 8, 47 - i * 4, Math.PI, 0); ctx.stroke(); }
  // Decorative pot and gold coins, with no link to game currency.
  ctx.fillStyle = '#3b4146'; ctx.beginPath(); ctx.ellipse(40, 12, 13, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#edc65e'; ctx.beginPath(); ctx.ellipse(40, 5, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8b692e'; ctx.lineWidth = 0.8;
  for (const [x, y] of [[34, 5], [41, 3], [47, 5]]) { ctx.beginPath(); ctx.ellipse(x, y, 3, 2, 0, 0, Math.PI * 2); ctx.stroke(); }
  for (const [x, y] of [[-39, 12], [-24, 21]]) {
    ctx.strokeStyle = '#448154'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3, y + 8); ctx.stroke();
    ctx.fillStyle = '#559866'; ctx.beginPath(); ctx.arc(x - 4, y, 4, 0, Math.PI * 2); ctx.arc(x, y - 5, 4, 0, Math.PI * 2); ctx.arc(x + 4, y, 4, 0, Math.PI * 2); ctx.fill();
  }
  return;
}
