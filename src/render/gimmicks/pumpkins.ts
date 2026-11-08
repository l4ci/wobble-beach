import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawPumpkins(ctx: CanvasRenderingContext2D, g: GimmickOf<'pumpkins'>): void {
  ctx.save(); ctx.translate(g.x, g.y);
  ctx.globalAlpha = Math.min(1, Math.max(0, (60 * 50 - g.t) / 60));
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 3, 38, 5, 0, 0, Math.PI * 2); ctx.fill();
  for (const [x, y, size] of [[-23, -7, 0.7], [21, -8, 0.8], [-1, -12, 1]]) {
    ctx.save(); ctx.translate(x, y); ctx.scale(size, size);
    ctx.fillStyle = '#c65d1b'; ctx.beginPath(); ctx.ellipse(0, 0, 17, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ee8c25'; ctx.beginPath(); ctx.ellipse(-6, 0, 8, 12, 0, 0, Math.PI * 2); ctx.ellipse(6, 0, 8, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f8a438'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#526537'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(-3, -18, 2, -19); ctx.stroke();
    ctx.fillStyle = '#63351e';
    for (const eye of [-6, 6]) { ctx.beginPath(); ctx.moveTo(eye, -6); ctx.lineTo(eye - 3, -1); ctx.lineTo(eye + 3, -1); ctx.closePath(); ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(-8, 3); ctx.lineTo(-3, 5); ctx.lineTo(0, 3); ctx.lineTo(3, 5); ctx.lineTo(8, 3); ctx.quadraticCurveTo(0, 14, -8, 3); ctx.fill();
    ctx.restore();
  }
  ctx.restore(); return;
}
