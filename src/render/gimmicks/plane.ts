import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawPlane(ctx: CanvasRenderingContext2D, g: GimmickOf<'plane'>): void {
  ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  // fuselage
  ctx.fillStyle = '#f3f3f3'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 6, 0, 0, Math.PI * 2); ctx.fill();
  // wing: wide root at the fuselage, narrow tip swept back and down
  ctx.fillStyle = '#d9d9d9'; ctx.beginPath(); ctx.moveTo(4, 1); ctx.lineTo(-8, 1); ctx.lineTo(-20, 11); ctx.lineTo(-14, 11); ctx.closePath(); ctx.fill();
  // fin at the top rear, swept back
  ctx.beginPath(); ctx.moveTo(-14, -3); ctx.lineTo(-22, -3); ctx.lineTo(-30, -15); ctx.lineTo(-25, -15); ctx.closePath(); ctx.fill();
  // tailplane
  ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-27, 0); ctx.lineTo(-30, 4); ctx.lineTo(-22, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2f8cff'; for (let i = 0; i < 5; i++) ctx.fillRect(-10 + i * 6, -3, 3, 2.5);      // windows
  ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.moveTo(22, -3); ctx.lineTo(27, 0); ctx.lineTo(22, 3); ctx.closePath(); ctx.fill();
  return;
}
