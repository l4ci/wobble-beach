import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawRow(ctx: CanvasRenderingContext2D, g: GimmickOf<'row'>, { far }: SeaEnv): void {
  if (far) return;
  // Ruderboot mit Ruderer
  ctx.translate(g.x, g.y + Math.sin(g.t * 0.08) * 1.5); ctx.scale(g.dir, 1);
  const stroke = Math.sin(g.t * 0.08);
  ctx.strokeStyle = '#8a5a2a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(-14 - stroke * 10, 8); ctx.moveTo(6, 0); ctx.lineTo(-6 - stroke * 10, 8); ctx.stroke();   // Ruder
  ctx.fillStyle = g.hull; ctx.beginPath(); ctx.moveTo(-22, -2); ctx.lineTo(22, -2); ctx.lineTo(16, 7); ctx.lineTo(-16, 7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffcc66'; ctx.beginPath(); ctx.arc(2 - stroke * 3, -13, 4, 0, Math.PI * 2); ctx.fill();                                   // Kopf
  ctx.fillStyle = '#2f8cff'; ctx.beginPath(); ctx.moveTo(-4 - stroke * 3, -9); ctx.lineTo(8 - stroke * 3, -9); ctx.lineTo(10, -2); ctx.lineTo(-6, -2); ctx.closePath(); ctx.fill(); // Körper
  if (g.wave! > 0) { ctx.strokeStyle = '#ffcc66'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(6, -8); ctx.lineTo(12 + Math.sin(g.t * 0.5) * 4, -20); ctx.stroke(); }   // winkt
  ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-28, 9); ctx.lineTo(-40, 11); ctx.stroke();   // Kielwasser
  return;
}
