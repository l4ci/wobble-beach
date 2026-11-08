import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawHedgehog(ctx: CanvasRenderingContext2D, g: GimmickOf<'hedgehog'>): void {
  ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 7, 18, 4, 0, 0, Math.PI * 2); ctx.fill();
  const pad = Math.sin(g.t * 0.2) * 2;
  ctx.fillStyle = '#c9a07a';              // Füße, Schnauze
  ctx.beginPath(); ctx.ellipse(-8 + pad, 6, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(8 - pad, 6, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(17, 1, 8, 5.5, 0.15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a3322'; ctx.beginPath(); ctx.ellipse(0, -1, 16, 11, 0, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();   // Stachelkleid
  ctx.strokeStyle = '#2b1d12'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) { const a = Math.PI * (1.05 + i * 0.11); ctx.beginPath(); ctx.moveTo(Math.cos(a) * 12, -1 + Math.sin(a) * 8); ctx.lineTo(Math.cos(a) * 19, -1 + Math.sin(a) * 14); ctx.stroke(); }
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(22, -1, 1.2, 0, Math.PI * 2); ctx.arc(24.5, 2, 1.6, 0, Math.PI * 2); ctx.fill();   // Auge, Nase
  ctx.restore(); return;
}
