import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawSatellite(ctx: CanvasRenderingContext2D, g: GimmickOf<'satellite'>): void {
  ctx.translate(g.x, g.y); ctx.rotate(Math.sin(g.t * 0.01) * 0.3);
  ctx.fillStyle = '#1d4e89'; ctx.fillRect(-34, -5, 22, 10); ctx.fillRect(12, -5, 22, 10);                  // Solarpanels
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
  for (let i = -30; i < 34; i += 5) { if (Math.abs(i + 2) < 11) continue; ctx.beginPath(); ctx.moveTo(i, -5); ctx.lineTo(i, 5); ctx.stroke(); }
  ctx.fillStyle = '#c9ccd1'; ctx.fillRect(-9, -7, 18, 14);                                               // Körper
  ctx.fillStyle = '#e8e8e8'; ctx.beginPath(); ctx.arc(0, -12, 6, Math.PI, 0); ctx.fill();                  // Schüssel
  ctx.fillStyle = (Math.floor(g.t / 30) % 2) ? '#ff5a5a' : '#550'; ctx.beginPath(); ctx.arc(6, 5, 1.5, 0, Math.PI * 2); ctx.fill();
  return;
}
