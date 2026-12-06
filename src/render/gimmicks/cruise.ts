import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawCruise(ctx: CanvasRenderingContext2D, g: GimmickOf<'cruise'>, { far }: SeaEnv): void {
  if (!far) return;
  if (!g.sinking) {
    ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
    drawCruiseArtwork(ctx, g);
  } else {
    // This pass follows the sea fill. Clip to the original hull waterline before translating fragments downward.
    ctx.beginPath(); ctx.rect(g.x - 300, g.y - 1000, 600, 1010); ctx.clip();
    ctx.translate(g.x, g.y); ctx.scale(g.dir, 1);
    const elapsed = g.sinking.elapsed, split = Math.min(1, elapsed / 35);
    const drop = elapsed * .08 + Math.max(0, elapsed - 35) * .95;
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(side * split * 14, drop); ctx.rotate(side * split * .22);
      ctx.beginPath(); ctx.rect(side < 0 ? -150 : 0, -150, 150, 300); ctx.clip();
      drawCruiseArtwork(ctx, g); ctx.restore();
    }
  }
  return;
}

/** Original ship artwork, also used by each clipped breakup fragment. */
function drawCruiseArtwork(ctx: CanvasRenderingContext2D, g: GimmickOf<'cruise'>): void {
  ctx.fillStyle = '#1d3b6e'; ctx.beginPath(); ctx.moveTo(-90, 0); ctx.lineTo(96, 0); ctx.lineTo(84, 10); ctx.lineTo(-84, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-80, -12, 160, 12); ctx.fillRect(-66, -24, 130, 12); ctx.fillRect(-50, -34, 90, 10);
  ctx.fillStyle = '#e63946'; ctx.fillRect(-90, 0, 186, 2.5);
  ctx.fillStyle = '#333'; ctx.fillRect(-20, -46, 10, 12); ctx.fillRect(4, -46, 10, 12);
  ctx.fillStyle = '#8aa4c4';
  for (let r = 0; r < 3; r++) for (let i = 0; i < [18, 14, 9][r]; i++) ctx.fillRect(-74 + i * 9 + r * 8, -9 - r * 11, 4, 4);
  // smoke
  ctx.fillStyle = 'rgba(200,200,200,.35)';
  for (let i = 0; i < 4; i++) { const p = ((g.t * 0.02) + i * 0.25) % 1; ctx.beginPath(); ctx.arc(-15 - p * 30 * g.dir * g.dir, -50 - p * 25, 3 + p * 6, 0, Math.PI * 2); ctx.fill(); }
}
