import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawWhale(ctx: CanvasRenderingContext2D, g: GimmickOf<'whale'>, { far }: SeaEnv): void {
  if (!far) return;
  // Wal am Horizont: Rücken hebt sich, Fontäne, Fluke beim Abtauchen
  const up = g.t < 60 ? g.t / 60 : g.t < 200 ? 1 : Math.max(0, 1 - (g.t - 200) / 60);
  ctx.translate(g.x, g.y);
  ctx.fillStyle = '#3b4a66'; ctx.beginPath(); ctx.ellipse(0, 4 - up * 6, 42, 10 * up + 1, 0, Math.PI, Math.PI * 2); ctx.fill();   // Rücken
  ctx.fillStyle = '#2d3a52'; ctx.beginPath(); ctx.moveTo(-6, 2 - up * 6); ctx.lineTo(2, -4 - up * 8); ctx.lineTo(8, 2 - up * 6); ctx.closePath(); ctx.fill();   // Finne
  if (g.t > 200 && g.t < 260) { const f = (g.t - 200) / 60, fh = Math.sin(f * Math.PI) * 14; ctx.fillStyle = '#3b4a66'; ctx.beginPath(); ctx.moveTo(-48, 4); ctx.lineTo(-58, 4 - fh); ctx.lineTo(-50, 2 - fh * 0.6); ctx.lineTo(-40, 4 - fh); ctx.closePath(); ctx.fill(); }   // Fluke
  return;
}
