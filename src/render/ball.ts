import { GROUND } from '../config/constants';
import type { BallState } from '../sim/types';
import { shadowSpan, type Shadow } from './daytime';
import type { BallStyle } from './ball-styles';

export function drawBall(ctx: CanvasRenderingContext2D, ball: BallState, ballR: number, shadow: Shadow | null, style: BallStyle, ground = GROUND): void {
  if (shadow) { const span = shadowSpan(shadow); ctx.fillStyle = 'rgba(0,0,0,.15)';
  ctx.beginPath(); ctx.ellipse(ball.x + span.off, ground + 4, ballR * span.scale * Math.max(0.3, 1 - (ground - ball.y) / 700), 6, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.save();
  ctx.translate(ball.x, ball.y);
  if (style.shapeExtent !== undefined) {
    ctx.rotate(ball.ang); style.draw(ctx, ballR);
    ctx.restore(); return;
  }
  // Muster (rotiert), dann feste Schattierung/Glanz darüber
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, ballR, 0, Math.PI * 2); ctx.clip();
  ctx.rotate(ball.ang); style.draw(ctx, ballR);
  ctx.restore();
  const sh = ctx.createRadialGradient(-10, -10, 4, 0, 0, ballR);
  sh.addColorStop(0, 'rgba(255,255,255,.45)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.28)');
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(0, 0, ballR, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, ballR - 0.75, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
