import type { GimmickOf } from '../../fx/gimmicks/types';

export function drawFireworks(ctx: CanvasRenderingContext2D, g: GimmickOf<'fireworks'>): void {
  ctx.translate(g.x, g.y);
  const fade = Math.min(1, g.t / 45, (1200 - g.t) / 90);
  // Three slow, distant blooms; no screen flash or particle side effects.
  for (let bloom = 0; bloom < 3; bloom++) {
    const phase = ((g.t + bloom * 110) % 360) / 360;
    const radius = 8 + phase * 25;
    ctx.globalAlpha = Math.max(0, fade * Math.sin(phase * Math.PI) * 0.85);
    ctx.strokeStyle = ['#ffd768', '#f49ba6', '#b6e6dc'][bloom]; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
    const bx = (bloom - 1) * 17, by = bloom === 1 ? -13 : 5;
    for (let ray = 0; ray < 12; ray++) {
      const angle = ray * Math.PI / 6 + bloom * 0.3;
      ctx.beginPath(); ctx.moveTo(bx + Math.cos(angle) * radius * 0.6, by + Math.sin(angle) * radius * 0.6);
      ctx.lineTo(bx + Math.cos(angle) * radius, by + Math.sin(angle) * radius); ctx.stroke();
    }
  }
  return;
}
