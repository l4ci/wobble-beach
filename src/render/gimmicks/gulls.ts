import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawGulls(ctx: CanvasRenderingContext2D, g: GimmickOf<'gulls'>): void {
  // Möwen: groß, weiß, gleiten mit langsamem Flügelschlag
  ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  for (let i = 0; i < g.n; i++) {
    const bx = g.x - i * 40 * g.dir, by = g.y + (i % 2) * 18 + Math.sin(g.t * 0.05 + i) * 4;
    const f = Math.sin(g.t * 0.1 + i * 1.3) * 6;
    ctx.strokeStyle = '#f4f4f4';
    ctx.beginPath(); ctx.moveTo(bx - 16, by + f); ctx.quadraticCurveTo(bx - 4, by - 4, bx, by); ctx.quadraticCurveTo(bx + 4, by - 4, bx + 16, by + f); ctx.stroke();
    ctx.strokeStyle = '#555'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx - 16, by + f); ctx.lineTo(bx - 12, by + f * 0.75); ctx.moveTo(bx + 16, by + f); ctx.lineTo(bx + 12, by + f * 0.75); ctx.stroke();
    ctx.lineWidth = 2.5;
  }
  return;
}
