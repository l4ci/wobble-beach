import type { CrabVariant } from '../../config/gimmick-state';
import type { GimmickOf } from '../../fx/gimmicks/types';

const COLORS: Record<CrabVariant, { body: string; legs: string; tips: string }> = {
  red: { body: '#e74c3c', legs: '#c0392b', tips: '#f4d58a' },
  blue: { body: '#3187c7', legs: '#e7bf45', tips: '#fff0b0' },
  purple: { body: '#9b65b7', legs: '#75468c', tips: '#e8c8ef' },
  olive: { body: '#7c8751', legs: '#796044', tips: '#d1c28d' },
  gold: { body: '#edc64f', legs: '#b78a26', tips: '#fff1a6' },
};

export function drawCrab(ctx: CanvasRenderingContext2D, g: GimmickOf<'partyCrab' | 'crab'>): void {
  const color = COLORS[g.type === 'crab' ? g.variant ?? 'red' : 'red'];
  const moving = g.type === 'partyCrab' || Math.sin(g.t * 0.05) > -0.2;
  ctx.save(); ctx.translate(g.x, g.y);
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 6, 16, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = color.legs; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {           // Beine (seitlich trippelnd)
    const ph = moving ? Math.sin(g.t * 0.6 + i * 1.5) * 3 : 0, lx = -9 + i * 6;
    ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx - 6, 8 + ph); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx + 6, 8 - ph); ctx.stroke();
  }
  ctx.fillStyle = color.body; ctx.beginPath(); ctx.ellipse(0, 0, 14, 8, 0, 0, Math.PI * 2); ctx.fill();
  const pinch = g.scare! > 0 ? -0.9 + Math.sin(g.t * 0.6) * 0.3 : Math.sin(g.t * 0.15) * 0.3;   // erschreckt: Scheren hoch
  for (const sd of [-1, 1]) {             // Scheren
    ctx.save(); ctx.translate(sd * 16, g.scare! > 0 ? -10 : -4); ctx.rotate(sd * (-0.6 + pinch));
    ctx.fillStyle = color.body; ctx.beginPath(); ctx.ellipse(0, 0, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color.tips; ctx.beginPath(); ctx.moveTo(sd * 3, -1); ctx.lineTo(sd * 7, -3); ctx.lineTo(sd * 5, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-4, -8, 2.5, 0, Math.PI * 2); ctx.arc(4, -8, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(-4, -8, 1.2, 0, Math.PI * 2); ctx.arc(4, -8, 1.2, 0, Math.PI * 2); ctx.fill();
  if (g.type === 'partyCrab') {
    ctx.fillStyle = '#b282ce'; ctx.beginPath(); ctx.moveTo(-8, -12); ctx.lineTo(0, -33); ctx.lineTo(8, -12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f3d46d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-5, -20); ctx.lineTo(4, -23); ctx.moveTo(-3, -27); ctx.lineTo(1, -29); ctx.stroke();
    ctx.fillStyle = '#f3d46d'; ctx.beginPath(); ctx.arc(0, -34, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore(); return;
}
