import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawDolphin(ctx: CanvasRenderingContext2D, g: GimmickOf<'dolphin'>, { far }: SeaEnv): void {
  if (far) return;
  // Dolphin: several arcs in a row, a bit further forward per jump
  const ph = (g.t % 80) / 70, vis = (g.t % 80) < 70;
  if (vis) {
    ctx.beginPath(); ctx.rect(g.x - 100, g.y - 120, 200, 120); ctx.clip();   // the jump breaks the surface
    const h = Math.sin(Math.min(1, ph) * Math.PI) * 48;
    ctx.translate(g.x + (ph - 0.5) * 60 * g.dir, g.y - h); ctx.scale(g.dir, 1); ctx.rotate((ph - 0.5) * 2.2);
    ctx.fillStyle = '#8fa6bd'; ctx.beginPath(); ctx.ellipse(0, 0, 22, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d8e2ec'; ctx.beginPath(); ctx.ellipse(2, 3, 16, 3.5, 0, 0, Math.PI * 2); ctx.fill();                  // light belly
    ctx.fillStyle = '#8fa6bd'; ctx.beginPath(); ctx.moveTo(-18, -1); ctx.lineTo(-30, -9); ctx.lineTo(-30, 7); ctx.closePath(); ctx.fill();   // fluke
    ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(4, -14); ctx.lineTo(8, -6); ctx.closePath(); ctx.fill();              // dorsal fin
    ctx.beginPath(); ctx.moveTo(22, -1); ctx.lineTo(30, 1); ctx.lineTo(22, 3); ctx.closePath(); ctx.fill();               // snout
    ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(14, -2, 1.5, 0, Math.PI * 2); ctx.fill();
  }
  return;
}
