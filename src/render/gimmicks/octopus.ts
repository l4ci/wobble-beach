import type { GimmickOf } from '../../fx/gimmicks/types';
import { octopusGeometry, quadraticPoint } from '../../fx/gimmick-geometry';
import type { SeaEnv } from './types';

export function drawOctopus(ctx: CanvasRenderingContext2D, g: GimmickOf<'octopus'>, { far }: SeaEnv): void {
  if (far) return;
  const { curve: { p0, p1, p2 }, curve, up } = octopusGeometry(g);
  if (up <= 0) return;
  ctx.beginPath(); ctx.rect(g.x - 60, g.y - 60, 120, 60); ctx.clip();
  ctx.fillStyle = '#99659d'; ctx.strokeStyle = '#754c83'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(p0.x - 9, p0.y);
  ctx.quadraticCurveTo(p1.x - 9, p1.y, p2.x - 2.5, p2.y + 1);
  ctx.quadraticCurveTo(p2.x, p2.y - 4, p2.x + 2.5, p2.y + 1);
  ctx.quadraticCurveTo(p1.x + 7, p1.y, p0.x + 9, p0.y);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#dba5bc'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(p0.x + 3 * g.dir, p0.y);
  ctx.quadraticCurveTo(p1.x + 3 * g.dir, p1.y, p2.x, p2.y + 2); ctx.stroke();
  for (let i = 1; i < 8; i++) {
    const u = i / 9, p = quadraticPoint(curve, u);
    ctx.fillStyle = '#f5cfcd'; ctx.strokeStyle = '#b67e9b'; ctx.lineWidth = .7;
    ctx.beginPath(); ctx.ellipse(p.x + 2 * g.dir, p.y, 2.3 - u * 1.3, 1.4 - u * .5, -.3 * g.dir, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(224,249,255,.7)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.ellipse(g.x, g.y, 15 + Math.sin(g.t * .08) * 2, 2, 0, Math.PI, Math.PI * 2); ctx.stroke();
}
