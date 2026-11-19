import type { GimmickOf } from '../../fx/gimmicks/types';
import type { SeaEnv } from './types';

export function drawJellyfish(ctx: CanvasRenderingContext2D, g: GimmickOf<'jellyfish'>, { far }: SeaEnv): void {
  if (far) return;
  const pulse = Math.sin(g.t * .055), bob = Math.sin(g.t * .035) * 1.5;
  ctx.translate(g.x, g.y + bob);
  ctx.globalAlpha = Math.min(1, g.t / 45, Math.max(0, (720 - g.t) / 60));
  if (g.night) { ctx.shadowColor = '#9af5ef'; ctx.shadowBlur = 7; }
  ctx.strokeStyle = g.night ? 'rgba(170,255,242,.8)' : 'rgba(228,208,244,.7)';
  ctx.lineWidth = 1; ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 2.8, sway = Math.sin(g.t * .045 + i * .8) * 2;
    ctx.beginPath(); ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + sway, 3, x - sway, 6, x + sway * .7, 8 + (i % 2)); ctx.stroke();
  }
  ctx.scale(1 + pulse * .07, 1 - pulse * .05);
  ctx.fillStyle = g.night ? 'rgba(160,241,231,.65)' : 'rgba(220,182,230,.6)';
  ctx.beginPath(); ctx.moveTo(-10, 0); ctx.bezierCurveTo(-10, -10, 10, -10, 10, 0);
  ctx.quadraticCurveTo(0, 3, -10, 0); ctx.fill();
  ctx.strokeStyle = g.night ? '#c1fff0' : '#ead8f1'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-10, 0); ctx.quadraticCurveTo(0, 3, 10, 0); ctx.stroke();
  ctx.shadowBlur = 0; ctx.fillStyle = g.night ? 'rgba(236,255,249,.8)' : 'rgba(255,248,255,.7)';
  ctx.beginPath(); ctx.ellipse(-3, -4, 3, 1.5, -.4, 0, Math.PI * 2); ctx.fill();
}
