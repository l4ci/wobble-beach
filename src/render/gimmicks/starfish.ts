import type { GimmickOf } from '../../fx/gimmicks/types';
import { STARFISH_TURN_TICKS } from '../../fx/gimmicks/starfish';

export function drawStarfish(ctx: CanvasRenderingContext2D, g: GimmickOf<'starfish'>): void {
  const p = g.turn / STARFISH_TURN_TICKS, ease = p * p * (3 - 2 * p);
  ctx.save(); ctx.translate(g.x, g.y);
  ctx.globalAlpha = Math.min(1, Math.max(0, (60 * 50 - g.t) / 60));
  ctx.fillStyle = 'rgba(103,62,30,.16)'; ctx.beginPath(); ctx.ellipse(0, 3, 18, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(g.angle + ease * Math.PI / 2);
  ctx.fillStyle = '#ee9b78'; ctx.strokeStyle = '#a75f4e'; ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let arm = 0; arm < 5; arm++) {
    const a = -Math.PI / 2 + arm * Math.PI * 2 / 5;
    const wiggle = arm === 0 ? Math.sin(p * Math.PI * 6) * Math.sin(p * Math.PI) * .22 : 0;
    const tx = Math.cos(a + wiggle) * 18, ty = Math.sin(a + wiggle) * 18;
    const sx = Math.cos(a - Math.PI / 5) * 7, sy = Math.sin(a - Math.PI / 5) * 7;
    const ex = Math.cos(a + Math.PI / 5) * 7, ey = Math.sin(a + Math.PI / 5) * 7;
    if (!arm) ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(tx * 1.15 - Math.sin(a) * 2, ty * 1.15 + Math.cos(a) * 2, tx, ty);
    ctx.quadraticCurveTo(tx * 1.15 + Math.sin(a) * 2, ty * 1.15 - Math.cos(a) * 2, ex, ey);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffd5a6';
  for (let arm = 0; arm < 5; arm++) {
    const a = -Math.PI / 2 + arm * Math.PI * 2 / 5;
    for (const r of [5, 10]) { ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 1, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.beginPath(); ctx.arc(0, 0, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
