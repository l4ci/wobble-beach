import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawSanta(ctx: CanvasRenderingContext2D, g: GimmickOf<'santa'>): void {
  ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  ctx.strokeStyle = '#d4b572'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(5, 0); ctx.quadraticCurveTo(50, 8, 93, -4); ctx.stroke();
  for (const x of [43, 82]) {
    const step = Math.sin(g.t * 0.08 + x) * 4;
    ctx.strokeStyle = '#74513c'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (const leg of [-7, 7]) { ctx.beginPath(); ctx.moveTo(x + leg, -1); ctx.lineTo(x + leg - 4, 9 + step); ctx.lineTo(x + leg + 1, 11 + step); ctx.stroke(); }
    ctx.fillStyle = '#a47b56'; ctx.beginPath(); ctx.ellipse(x, -5, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 7, -6); ctx.lineTo(x + 10, -18); ctx.lineTo(x + 16, -15); ctx.lineTo(x + 18, -7); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#765740'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x + 12, -17); ctx.lineTo(x + 9, -27); ctx.lineTo(x + 4, -29); ctx.moveTo(x + 9, -24); ctx.lineTo(x + 14, -28); ctx.stroke();
    ctx.fillStyle = '#292c30'; ctx.beginPath(); ctx.arc(x + 15, -15, 1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b95949'; ctx.beginPath(); ctx.arc(x + 18, -10, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#b6363e'; ctx.beginPath(); ctx.moveTo(-29, -7); ctx.lineTo(-8, -3); ctx.quadraticCurveTo(9, 2, 14, -10); ctx.lineTo(16, 3); ctx.quadraticCurveTo(3, 13, -25, 6); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#e8c779'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-31, 13); ctx.lineTo(12, 13); ctx.quadraticCurveTo(23, 13, 22, 6); ctx.stroke();
  ctx.fillStyle = '#6b7852'; ctx.beginPath(); ctx.ellipse(-24, -10, 9, 12, -0.25, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d64c4c'; ctx.beginPath(); ctx.ellipse(-5, -10, 9, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#efc5a2'; ctx.beginPath(); ctx.arc(-4, -23, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6e8'; ctx.beginPath(); ctx.moveTo(-10, -22); ctx.quadraticCurveTo(-4, -9, 2, -22); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d64c4c'; ctx.beginPath(); ctx.moveTo(-11, -27); ctx.lineTo(-5, -37); ctx.lineTo(4, -27); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#fff6e8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-11, -27); ctx.lineTo(3, -27); ctx.stroke();
  ctx.beginPath(); ctx.arc(-5, -37, 2, 0, Math.PI * 2); ctx.fillStyle = '#fff6e8'; ctx.fill();
  return;
}
