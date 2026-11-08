import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawSeal(ctx: CanvasRenderingContext2D, g: GimmickOf<'seal'>): void {
  ctx.save(); ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
  const awake = g.snort > 0 || g.t > 60 * 40;
  const breath = Math.sin(g.t * 0.04) * 1.5, lift = g.snort > 0 ? Math.sin((40 - g.snort) / 40 * Math.PI) * 10 : 0;
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 8, 34, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8c8578'; ctx.beginPath(); ctx.ellipse(-6, 0, 30, 11 + breath * 0.5, 0, 0, Math.PI * 2); ctx.fill();          // Körper
  ctx.beginPath(); ctx.moveTo(-32, 2); ctx.lineTo(-44, -6); ctx.lineTo(-40, 6); ctx.closePath(); ctx.fill();                        // Hinterflossen
  ctx.beginPath(); ctx.ellipse(2, 7, 8, 3.5, 0.4, 0, Math.PI * 2); ctx.fill();                                                       // Vorderflosse
  ctx.fillStyle = '#9a9386'; ctx.beginPath(); ctx.ellipse(20, -4 - lift, 11, 9, 0, 0, Math.PI * 2); ctx.fill();                      // Kopf
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(29, -5 - lift, 1.8, 0, Math.PI * 2); ctx.fill();                                   // Nase
  if (awake) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(22, -7 - lift, 1.6, 0, Math.PI * 2); ctx.fill(); }            // Auge auf
  else { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(22, -7, 2.2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }   // Auge zu
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; for (const wy of [-3, -1, 1]) { ctx.beginPath(); ctx.moveTo(26, wy - lift); ctx.lineTo(34, wy - 1 - lift); ctx.stroke(); }   // Schnurrhaare
  if (!awake) { ctx.scale(g.dir, 1); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = 'bold 11px system-ui, sans-serif'; const z = (g.t * 0.03) % 1; ctx.globalAlpha = 1 - z; ctx.fillText('z', g.dir * 24 + z * 10, -16 - z * 16); ctx.font = 'bold 8px system-ui, sans-serif'; ctx.fillText('z', g.dir * 30 + z * 10, -24 - z * 16); }   // schnarcht
  ctx.restore(); return;
}
