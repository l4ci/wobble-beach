import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawMeteor(ctx: CanvasRenderingContext2D, g: GimmickOf<'meteor'>): void {
  const ang = Math.atan2(g.vy, g.v * g.dir);
  ctx.translate(g.x, g.y); ctx.rotate(ang);
  const tail = ctx.createLinearGradient(0, 0, -90, 0);
  tail.addColorStop(0, 'rgba(255,200,120,.9)'); tail.addColorStop(1, 'rgba(255,120,60,0)');
  ctx.fillStyle = tail; ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(-90, 0); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffe9b0'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a5a3a'; ctx.beginPath(); ctx.arc(1, 0, 3, 0, Math.PI * 2); ctx.fill();
  return;
}
