import { GROUND, MAX_FALL, NET_W } from '../config/constants';
import { ballG } from './ball';
import { netXOf, widthOf } from './side';
import type { MatchConfig, MatchState } from './types';

export interface Prediction { x: number; y: number; t: number; ground?: true }

export function predict(m: MatchState, cfg: MatchConfig, targetY: number): Prediction {
  const W = widthOf(cfg), NET_X = netXOf(cfg), BALL_R = cfg.ballR, NET_TOP = cfg.netTop, wallK = Math.min(1, cfg.bounceK), sideK = Math.min(1, 0.8 * cfg.bounceK);
  let x = m.ball.x, y = m.ball.y, vx = m.ball.vx, vy = m.ball.vy;
  for (let i = 0; i < 500; i++) {
    vy = Math.min(vy + ballG(cfg), MAX_FALL); x += vx; y += vy;
    if (x < BALL_R) { x = BALL_R; vx = -vx * wallK; }
    if (x > W - BALL_R) { x = W - BALL_R; vx = -vx * wallK; }
    if (y + BALL_R > NET_TOP && Math.abs(x - NET_X) < NET_W / 2 + BALL_R) {
      vx = -vx * sideK; x = x < NET_X ? NET_X - NET_W / 2 - BALL_R : NET_X + NET_W / 2 + BALL_R;
    }
    if (vy > 0 && y >= targetY) return { x, y, t: i };
    if (y >= GROUND - BALL_R) return { x, y, t: i, ground: true };
  }
  return { x, y, t: 500 };
}
