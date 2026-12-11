import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, HIT_SPEED } from '../config/constants';
import { collideNet } from './ball';
import { wobble } from './blob';
import { pickPlan } from './bot';
import { rallyFactor } from './side';
import type { SimEvent } from './events';
import type { Rng } from './rng';
import { hypot } from './math';
import { pointFor } from './rules';
import type { BallState, BlobState, MatchConfig, MatchState, Side } from './types';
import { SIM_VERSION } from './version';

/** Legacy `circleHit(cx, cy, r, b)`; `ball`/`ballR` were globals. */
function circleHit(ball: BallState, ballR: number, bounceK: number, rallyK: number, cx: number, cy: number, r: number, b: BlobState): boolean {
  const dx = ball.x - cx, dy = ball.y - cy;
  const d = hypot(dx, dy), min = r + ballR;
  if (d < min && d > 0.001) {
    const nx = dx / d, ny = dy / d;
    ball.x = cx + nx * min; ball.y = cy + ny * min;
    // hit control: the blob's movement feeds into the ball (running → direction, jump → force)
    ball.vx = (nx * HIT_SPEED + b.vx * 0.3) * bounceK * rallyK; ball.vy = (ny * HIT_SPEED + (b.vy < 0 ? b.vy * 0.25 : 0)) * bounceK * rallyK;
    return true;
  }
  return false;
}

export function blobBallCollision(m: MatchState, idx: Side, cfg: MatchConfig, rng: Rng, out: SimEvent[]): void {
  const b = m.blobs[idx], ball = m.ball, k = cfg.blobK;
  const fromX = ball.x, fromY = ball.y;
  // legacy used bitwise `|`: both circles are always tested, upper first
  // Speed-up rally (#1697): this hit is touch `rally + 1`; while the cool-down runs it is the touch already counted. Capped, so the ball never outruns the walls' and the net's reach.
  const rallyK = cfg.speedUp ? rallyFactor(m.stats.rally + (b.cd === 0 ? 1 : 0)) : 1;
  const hitUp = circleHit(ball, cfg.ballR, cfg.bounceK, rallyK, b.x, b.y - BLOB_UP_Y * k, BLOB_R_UP * k, b);
  const hitLow = circleHit(ball, cfg.ballR, cfg.bounceK, rallyK, b.x, b.y - BLOB_LOW_Y * k, BLOB_R_LOW * k, b);
  if ((hitUp || hitLow) && (cfg.simVersion ?? SIM_VERSION) >= 7 && collideNet(m, cfg, out, fromX, fromY)) {
    // Keep the net correction from gifting the ball height. The pressing player
    // yields the smallest horizontal space that clears both collision circles.
    const priorX = b.x;
    const circles = [[b.y - BLOB_UP_Y * k, BLOB_R_UP * k], [b.y - BLOB_LOW_Y * k, BLOB_R_LOW * k]] as const;
    for (const [cy, r] of circles) {
      const dy = ball.y - cy, min = r + cfg.ballR;
      if (Math.abs(dy) < min) {
        const gap = Math.sqrt(min * min - dy * dy);
        b.x = idx === 0 ? Math.min(b.x, ball.x - gap) : Math.max(b.x, ball.x + gap);
      }
    }
    if (b.x !== priorX) b.vx = 0; // blocked, as at the post; the hit impulse is already set
  }
  if ((hitUp || hitLow) && b.cd === 0) {
    b.cd = 8;
    if (ball.lastHitBy !== idx) { m.touches[idx] = 0; m.touches[1 - idx] = 0; }
    m.touches[idx]++;
    ball.lastHitBy = idx;
    m.stats.rally++; m.stats.touches[idx]++;
    const speed = hypot(ball.vx, ball.vy) / rallyK;   // the speed-up makes no smash
    const smash = speed > (HIT_SPEED + 1.5) * cfg.bounceK;
    if (smash) { m.hitStop = 3; m.stats.smashes[idx]++; }
    out.push({ kind: 'hit', idx, smash, x: ball.x, y: ball.y });
    wobble(b, smash ? 0.36 : 0.28); b.swayV += (ball.vx > 0 ? -1 : 1) * 2.5;
    if (cfg.isBot[idx]) pickPlan(m, idx, cfg, rng);
    if (m.touches[idx] > cfg.maxTouches) {
      m.stats.faults[idx]++;
      pointFor(m, (1 - idx) as Side, cfg, out, 'touches', true);
    }
  }
}
