import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawWorm(ctx: CanvasRenderingContext2D, g: GimmickOf<'worm'>): void {
  // auftauchen (0-60), umschauen (60-180), abtauchen (180-240)
  const up = g.t < 60 ? g.t / 60 : g.t < 180 ? 1 : 1 - (g.t - 180) / 60;
  const h = up * 44;
  ctx.save();
  ctx.beginPath(); ctx.rect(g.x - 40, g.y - 70, 80, 70); ctx.clip();   // nur über dem Sandloch sichtbar
  ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.beginPath(); ctx.ellipse(g.x, g.y, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
  const lean = Math.sin(g.t * 0.06) * 8 * (g.t > 60 && g.t < 180 ? 1 : 0.3);
  ctx.strokeStyle = '#d08a5a'; ctx.lineWidth = 16; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(g.x, g.y + 10); ctx.quadraticCurveTo(g.x - lean, g.y - h * 0.5, g.x + lean, g.y - h); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.12)'; ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) { const yy = g.y - h * i / 4; ctx.beginPath(); ctx.moveTo(g.x - 7, yy); ctx.lineTo(g.x + 7, yy); ctx.stroke(); }
  if (h > 20) {
    const hx = g.x + lean, hy = g.y - h;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx - 4, hy - 2, 3.5, 0, Math.PI * 2); ctx.arc(hx + 4, hy - 2, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111'; const look = Math.sin(g.t * 0.04) * 1.5;
    ctx.beginPath(); ctx.arc(hx - 4 + look, hy - 2, 1.6, 0, Math.PI * 2); ctx.arc(hx + 4 + look, hy - 2, 1.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
