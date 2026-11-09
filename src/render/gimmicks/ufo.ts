import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawUfo(ctx: CanvasRenderingContext2D, g: GimmickOf<'ufo'>): void {
  const bob = Math.sin(g.t * 0.08) * 6;
  ctx.translate(g.x, g.y + bob);
  ctx.fillStyle = 'rgba(140,255,200,.35)'; ctx.beginPath(); ctx.ellipse(0, 2, 30, 9, 0, 0, Math.PI * 2); ctx.fill();   // Schein
  ctx.fillStyle = '#9fd3ff'; ctx.beginPath(); ctx.arc(0, -6, 11, Math.PI, 0); ctx.fill();                                 // Kuppel
  ctx.fillStyle = '#8e9aa8'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 7, 0, 0, Math.PI * 2); ctx.fill();                   // Scheibe
  for (let i = 0; i < 5; i++) { ctx.fillStyle = (Math.floor(g.t / 8) + i) % 3 === 0 ? '#ffe56b' : '#ff5a5a'; ctx.beginPath(); ctx.arc(-18 + i * 9, 2.5, 2, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#334'; ctx.beginPath(); ctx.arc(-3, -9, 1.5, 0, Math.PI * 2); ctx.arc(3, -9, 1.5, 0, Math.PI * 2); ctx.fill(); // Augen des Piloten
  return;
}
