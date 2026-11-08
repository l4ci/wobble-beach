import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawBats(ctx: CanvasRenderingContext2D, g: GimmickOf<'bats'>): void {
  // Fledermäuse: dunkle Silhouette mit hellem Rand, schnell flatternd, leicht sinusförmige Bahn
  ctx.lineJoin = 'round';
  for (let i = 0; i < g.n; i++) {
    const bx = g.x - i * 30 * g.dir + Math.sin(g.t * 0.06 + i * 2.1) * 8, by = g.y + Math.sin(g.t * 0.08 + i * 1.7) * 16 + (i % 3) * 10;
    const f = Math.sin(g.t * 0.4 + i * 1.1);     // Flügelschlag -1..1
    ctx.save(); ctx.translate(bx, by); ctx.scale(g.dir, 1);
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.quadraticCurveTo(-7, -9 - f * 5, -17, -3 - f * 9); ctx.lineTo(-13, -1 - f * 4);   // linker Flügel, Zacken
    ctx.lineTo(-9, 1 - f * 2); ctx.lineTo(-5, 1); ctx.lineTo(0, 5);
    ctx.lineTo(5, 1); ctx.lineTo(9, 1 - f * 2); ctx.lineTo(13, -1 - f * 4); ctx.lineTo(17, -3 - f * 9);
    ctx.quadraticCurveTo(7, -9 - f * 5, 0, -3); ctx.closePath();
    ctx.fillStyle = '#0a0d1e'; ctx.fill();
    ctx.strokeStyle = 'rgba(150,165,220,.55)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-2, -4); ctx.lineTo(-3, -8); ctx.lineTo(0, -5); ctx.lineTo(3, -8); ctx.lineTo(2, -4); ctx.closePath(); ctx.fillStyle = '#0a0d1e'; ctx.fill();   // Ohren
    ctx.restore();
  }
  return;
}
