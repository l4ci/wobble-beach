import { BALL_G0, GROUND, MAX_FALL, NET_TOP, NET_W, NET_X, W } from '../config/constants';
import type { SimEvent } from './events';
import { pointFor } from './rules';
import type { MatchConfig, MatchState } from './types';

export function ballG(cfg: MatchConfig): number { return BALL_G0 * cfg.gravityK; }

export function updateBall(m: MatchState, cfg: MatchConfig, out: SimEvent[]): void {
  const ball = m.ball, BALL_R = cfg.ballR;
  ball.vy = Math.min(ball.vy + ballG(cfg), MAX_FALL);
  ball.x += ball.vx; ball.y += ball.vy;
  ball.ang += ball.vx * 0.03;
  m.trail.push({ x: ball.x, y: ball.y }); if (m.trail.length > 10) m.trail.shift();

  // Wände & Decke
  if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = -ball.vx; out.push({ kind: 'wall' }); }
  if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -ball.vx; out.push({ kind: 'wall' }); }

  // Netz (Pfosten als Rechteck + runde Kappe)
  const hw = NET_W / 2;
  const dxTop = ball.x - NET_X, dyTop = ball.y - NET_TOP;
  const dTop = Math.hypot(dxTop, dyTop);
  if (ball.y < NET_TOP && dTop < BALL_R + hw) {
    const nx = dxTop / dTop, ny = dyTop / dTop;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) { ball.vx -= 2 * dot * nx; ball.vy -= 2 * dot * ny; ball.vx *= 0.85; ball.vy *= 0.85; }
    ball.x = NET_X + nx * (BALL_R + hw); ball.y = NET_TOP + ny * (BALL_R + hw);
    out.push({ kind: 'net' });
  } else if (ball.y >= NET_TOP && Math.abs(dxTop) < BALL_R + hw) {
    if (dxTop < 0) { ball.x = NET_X - hw - BALL_R; if (ball.vx > 0) ball.vx = -ball.vx * 0.8; }
    else { ball.x = NET_X + hw + BALL_R; if (ball.vx < 0) ball.vx = -ball.vx * 0.8; }
    out.push({ kind: 'net' });
  }

  // Boden
  if (ball.y > GROUND - BALL_R) {
    ball.y = GROUND - BALL_R;
    const side = ball.x < NET_X ? 0 : 1;
    pointFor(m, side === 0 ? 1 : 0, cfg, out, cfg.mode !== 'bot' ? 'Ball auf der Seite von ' + cfg.names[side] : (side === 0 ? 'Ball auf deiner Seite' : 'Ball auf Bot-Seite'));
  }
}
