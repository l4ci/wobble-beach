import { BALL_G0, GROUND, MAX_FALL, NET_W } from '../config/constants';
import type { SimEvent } from './events';
import { hypot } from './math';
import { pointFor } from './rules';
import { netXOf, runOf, widthOf } from './side';
import type { MatchConfig, MatchState } from './types';
import { SIM_VERSION } from './version';

export function ballG(cfg: MatchConfig): number { return BALL_G0 * cfg.gravityK * runOf(cfg).ballFall; }

export function updateBall(m: MatchState, cfg: MatchConfig, out: SimEvent[]): void {
  const ball = m.ball, BALL_R = cfg.ballR, W = widthOf(cfg);
  const fromX = ball.x, fromY = ball.y;
  // A wall and a net side never add speed, so a bouncy ball (#1692) cannot pump itself up between them
  const wallK = Math.min(1, cfg.bounceK);
  ball.vy = Math.min(ball.vy + ballG(cfg), MAX_FALL);
  ball.x += ball.vx; ball.y += ball.vy;
  ball.ang += ball.vx * 0.03;
  m.trail.push({ x: ball.x, y: ball.y }); if (m.trail.length > 10) m.trail.shift();

  // walls & ceiling
  if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = -ball.vx * wallK; out.push({ kind: 'wall' }); }
  if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -ball.vx * wallK; out.push({ kind: 'wall' }); }

  collideNet(m, cfg, out, fromX, fromY);

  // ground
  if (ball.y > GROUND - BALL_R) {
    ball.y = GROUND - BALL_R;
    const side = ball.x < netXOf(cfg) ? 0 : 1;
    pointFor(m, side === 0 ? 1 : 0, cfg, out, 'ground');
  }
}

/** Net contact without advancing time; also used after a player displaces the ball (v7). */
export function collideNet(m: MatchState, cfg: MatchConfig, out: SimEvent[], fromX = m.ball.x, fromY = m.ball.y): boolean {
  const ball = m.ball, BALL_R = cfg.ballR, NET_TOP = cfg.netTop, NET_X = netXOf(cfg);
  const sideK = Math.min(1, 0.8 * cfg.bounceK), capK = Math.min(1, 0.85 * cfg.bounceK);
  // Preserve the incoming side below the top, including an already squeezed historic state.
  const keepSide = (cfg.simVersion ?? SIM_VERSION) >= 7 && fromY >= NET_TOP && ball.y >= NET_TOP;
  const crossed = keepSide && (fromX < NET_X) !== (ball.x < NET_X);
  const sideX = keepSide ? fromX - NET_X : ball.x - NET_X;
  // net (post as a rectangle + round cap)
  const hw = NET_W / 2;
  const dxTop = ball.x - NET_X, dyTop = ball.y - NET_TOP;
  const dTop = hypot(dxTop, dyTop);
  if (ball.y < NET_TOP && dTop < BALL_R + hw) {
    const nx = dxTop / dTop, ny = dyTop / dTop;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) { ball.vx -= 2 * dot * nx; ball.vy -= 2 * dot * ny; ball.vx *= capK; ball.vy *= capK; }
    ball.x = NET_X + nx * (BALL_R + hw); ball.y = NET_TOP + ny * (BALL_R + hw);
    out.push({ kind: 'net' });
    return true;
  } else if (ball.y >= NET_TOP && (Math.abs(dxTop) < BALL_R + hw || crossed)) {
    if (sideX < 0) { ball.x = NET_X - hw - BALL_R; if (ball.vx > 0) ball.vx = -ball.vx * sideK; }
    else { ball.x = NET_X + hw + BALL_R; if (ball.vx < 0) ball.vx = -ball.vx * sideK; }
    out.push({ kind: 'net' });
    return true;
  }

  return false;
}
