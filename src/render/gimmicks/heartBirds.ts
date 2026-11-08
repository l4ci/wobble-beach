import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawHeartBirds(ctx: CanvasRenderingContext2D, g: GimmickOf<'heartBirds'>): void {
  ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  ctx.strokeStyle = '#fff4f2'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  for (const [x, y] of [[0, -7], [-25, 8]]) {
    const flap = Math.sin(g.t * 0.08 + x) * 5;
    ctx.beginPath(); ctx.moveTo(x - 12, y + flap); ctx.quadraticCurveTo(x - 4, y - 5, x, y); ctx.quadraticCurveTo(x + 4, y - 5, x + 12, y + flap); ctx.stroke();
    ctx.fillStyle = '#e7b658'; ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.lineTo(x + 7, y + 1); ctx.lineTo(x + 2, y + 2); ctx.fill();
  }
  for (let i = 0; i < 4; i++) {
    ctx.save(); ctx.translate(-45 - i * 17, Math.sin(g.t * 0.025 + i) * 7);
    ctx.globalAlpha = 0.65 - i * 0.12; ctx.fillStyle = '#ee91a2';
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.bezierCurveTo(-11, -2, -5, -9, 0, -4); ctx.bezierCurveTo(5, -9, 11, -2, 0, 4); ctx.fill(); ctx.restore();
  }
  return;
}
