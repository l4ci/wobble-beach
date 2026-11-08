import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawSnowman(ctx: CanvasRenderingContext2D, g: GimmickOf<'snowman'>): void {
  ctx.save(); ctx.translate(g.x, g.y);
  ctx.globalAlpha = Math.max(0, Math.min(1, (3000 - g.t) / 60));
  ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(0, 4, 23, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#806149'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * 8, -24); ctx.lineTo(side * 29, -29); ctx.lineTo(side * 31, -34); ctx.moveTo(side * 24, -28); ctx.lineTo(side * 30, -24); ctx.stroke(); }
  ctx.fillStyle = '#f2f5f0'; ctx.strokeStyle = '#d0dfdf'; ctx.lineWidth = 1;
  for (const [y, rx, ry] of [[-7, 17, 14], [-22, 12, 11], [-36, 9, 8]]) { ctx.beginPath(); ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = '#b94648'; ctx.fillRect(-10, -31, 20, 4); ctx.fillRect(5, -28, 4, 12);
  ctx.fillStyle = '#424b50'; ctx.fillRect(-9, -54, 18, 11); ctx.fillRect(-13, -44, 26, 3);
  ctx.fillStyle = '#bc5552'; ctx.fillRect(-9, -47, 18, 3);
  ctx.fillStyle = '#34464d';
  for (const [x, y] of [[-3, -37], [3, -37], [0, -22], [0, -16], [0, -6]]) { ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#dd943e'; ctx.beginPath(); ctx.moveTo(0, -35); ctx.lineTo(12, -33); ctx.lineTo(0, -32); ctx.closePath(); ctx.fill();
  ctx.restore(); return;
}
