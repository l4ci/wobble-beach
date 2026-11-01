import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, HIT_SPEED } from '../config/constants';
import { wobble } from './blob';
import { pickPlan } from './bot';
import type { SimEvent } from './events';
import type { Rng } from './rng';
import { pointFor } from './rules';
import type { BallState, BlobState, MatchConfig, MatchState, Side } from './types';

/** Legacy `circleHit(cx, cy, r, b)`; `ball`/`ballR` were globals. */
export function circleHit(ball: BallState, ballR: number, cx: number, cy: number, r: number, b: BlobState): boolean {
  const dx = ball.x - cx, dy = ball.y - cy;
  const d = Math.hypot(dx, dy), min = r + ballR;
  if (d < min && d > 0.001) {
    const nx = dx / d, ny = dy / d;
    ball.x = cx + nx * min; ball.y = cy + ny * min;
    // Schlagkontrolle: Bewegung des Blobs fließt in den Ball ein (Laufen → Richtung, Sprung → Wucht)
    ball.vx = nx * HIT_SPEED + b.vx * 0.3; ball.vy = ny * HIT_SPEED + (b.vy < 0 ? b.vy * 0.25 : 0);
    return true;
  }
  return false;
}

export function blobBallCollision(m: MatchState, idx: Side, cfg: MatchConfig, rng: Rng, out: SimEvent[]): void {
  const b = m.blobs[idx], ball = m.ball;
  // legacy used bitwise `|`: both circles are always tested, upper first
  const hitUp = circleHit(ball, cfg.ballR, b.x, b.y - BLOB_UP_Y, BLOB_R_UP, b);
  const hitLow = circleHit(ball, cfg.ballR, b.x, b.y - BLOB_LOW_Y, BLOB_R_LOW, b);
  if ((hitUp || hitLow) && b.cd === 0) {
    b.cd = 8;
    if (ball.lastHitBy !== idx) { m.touches[idx] = 0; m.touches[1 - idx] = 0; }
    m.touches[idx]++;
    ball.lastHitBy = idx;
    m.stats.rally++; m.stats.touches[idx]++;
    const speed = Math.hypot(ball.vx, ball.vy);
    const smash = speed > HIT_SPEED + 1.5;
    if (smash) { m.hitStop = 3; m.stats.smashes[idx]++; }
    out.push({ kind: 'hit', idx, smash, x: ball.x, y: ball.y });
    wobble(b, smash ? 0.36 : 0.28); b.swayV += (ball.vx > 0 ? -1 : 1) * 2.5;
    if (cfg.isBot[idx]) pickPlan(m, idx, rng);
    if (m.touches[idx] > cfg.maxTouches) {
      m.stats.faults[idx]++;
      const who = cfg.mode !== 'bot' ? cfg.names[idx] + ' hat' : (idx === 0 ? 'Du hast' : 'Bot hat');
      pointFor(m, (1 - idx) as Side, cfg, out, who + ' den Ball zu oft berührt', true);
    }
  }
}
