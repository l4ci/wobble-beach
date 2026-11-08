import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SkyEnv } from './types';

export function drawSwallows(ctx: CanvasRenderingContext2D, g: GimmickOf<'swallows'>, { dark }: SkyEnv): void {
  // Schwalben: klein, dunkel, schnell und zackig
  ctx.strokeStyle = dark; ctx.lineWidth = 1.6;
  for (let i = 0; i < g.n; i++) {
    const bx = g.x - i * 18 * g.dir + Math.sin(g.t * 0.07 + i * 2) * 6, by = g.y + Math.sin(g.t * 0.09 + i * 1.7) * 14 + (i % 3) * 8;
    const f = Math.sin(g.t * 0.45 + i) * 4;
    ctx.beginPath(); ctx.moveTo(bx - 6, by + f); ctx.lineTo(bx, by - 1); ctx.lineTo(bx + 6, by + f); ctx.stroke();
  }
  return;
}
