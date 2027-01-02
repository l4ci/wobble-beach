import { HIT_SPEED } from '../config/constants';
import { collideNet } from './ball';
import { wobble } from './blob';
import { STAND } from './moves-port';
import { pickPlan } from './bot';
import { mateCdOf, opp, rallyFactor, runOf, sideOf, sizeOf, touchLimit, whoOf } from './side';
import type { SimEvent } from './events';
import type { Rng } from './rng';
import { hypot } from './math';
import { pointFor } from './rules';
import type { BallState, BlobState, MatchConfig, MatchState, Place } from './types';
import { SIM_VERSION } from './version';

/** Legacy `circleHit(cx, cy, r, b)`; `ball`/`ballR` were globals. */
function circleHit(ball: BallState, ballR: number, bounceK: number, rallyK: number, cx: number, cy: number, r: number, b: BlobState, half: number, n: { x: number; y: number }): boolean {
  if (half) cx = Math.max(cx - half, Math.min(cx + half, ball.x));   // the flat body of a playtest move is a capsule
  const dx = ball.x - cx, dy = ball.y - cy;
  const d = hypot(dx, dy), min = r + ballR;
  if (d < min && d > 0.001) {
    const nx = dx / d, ny = dy / d;
    ball.x = cx + nx * min; ball.y = cy + ny * min;
    // hit control: the blob's movement feeds into the ball (running → direction, jump → force)
    ball.vx = (nx * HIT_SPEED + b.vx * 0.3) * bounceK * rallyK; ball.vy = (ny * HIT_SPEED + (b.vy < 0 ? b.vy * 0.25 : 0)) * bounceK * rallyK;
    n.x = nx; n.y = ny;
    return true;
  }
  return false;
}

export function blobBallCollision(m: MatchState, place: Place, cfg: MatchConfig, rng: Rng, out: SimEvent[]): void {
  const idx = sideOf(place), b = m.blobs[place]!, ball = m.ball, k = sizeOf(cfg, idx), powerK = cfg.bounceK * runOf(cfg).hit[idx];
  const fromX = ball.x, fromY = ball.y;
  const mateCd = mateCdOf(m, place), fresh = b.cd === 0 && mateCd === 0;   // two teammates at one ball: one touch (#3000)
  // legacy used bitwise `|`: both circles are always tested, upper first
  // Speed-up rally (#1697): this hit is touch `rally + 1`; while the cool-down runs it is the touch already counted. Capped, so the ball never outruns the walls' and the net's reach.
  const rallyK = cfg.speedUp ? rallyFactor(m.stats.rally + (fresh ? 1 : 0)) : 1;
  if (cfg.moves?.passes(m, place, cfg, rallyK, out)) return;
  const s = cfg.moves?.shape(b) ?? STAND, half = s.half * k, normal = { x: 0, y: -1 };
  const hitUp = circleHit(ball, cfg.ballR, powerK, rallyK, b.x, b.y - s.upY * k, s.upR * k, b, half, normal);
  const hitLow = circleHit(ball, cfg.ballR, powerK, rallyK, b.x, b.y - s.lowY * k, s.lowR * k, b, half, normal);
  if (hitUp || hitLow) cfg.moves?.hit(m, place, cfg, rallyK, normal.x, normal.y, out);
  if ((hitUp || hitLow) && (cfg.simVersion ?? SIM_VERSION) >= 7 && collideNet(m, cfg, out, fromX, fromY)) {
    // Keep the net correction from gifting the ball height. The pressing player
    // yields the smallest horizontal space that clears both collision circles.
    const priorX = b.x;
    const circles = [[b.y - s.upY * k, s.upR * k], [b.y - s.lowY * k, s.lowR * k]] as const;
    for (const [cy, r] of circles) {
      const dy = ball.y - cy, min = r + cfg.ballR;
      if (half && hypot(Math.max(0, Math.abs(ball.x - b.x) - half), dy) > min - 0.01) continue;   // on top of the flat body, not squeezed
      if (Math.abs(dy) < min) {
        const gap = Math.sqrt(min * min - dy * dy) + half;
        b.x = idx === 0 ? Math.min(b.x, ball.x - gap) : Math.max(b.x, ball.x + gap);
      }
    }
    if (b.x !== priorX) { b.vx = 0; cfg.team?.tower.carry(m, place, b.x - priorX); } // blocked, as at the post; the hit impulse is already set
  }
  if ((hitUp || hitLow) && b.cd === 0 && mateCd > 0) b.cd = Math.max(mateCd, 3);   // joins the teammate's touch, and one long contact stays one touch
  if ((hitUp || hitLow) && fresh) {
    b.cd = 8;
    if (ball.lastHitBy !== idx) { m.touches[idx] = 0; m.touches[opp(idx)] = 0; }
    m.touches[idx]++;
    ball.lastHitBy = idx;
    const own = m.stats.places;
    m.stats.rally++; m.stats.touches[idx]++; if (own) own.touches[place]++;
    const speed = hypot(ball.vx, ball.vy) / rallyK;   // the speed-up makes no smash
    const smash = speed > (HIT_SPEED + 1.5) * powerK;   // nor does Hard Hit (#2976)
    if (smash) { m.hitStop = 3; m.stats.smashes[idx]++; if (own) own.smashes[place]++; }
    out.push({ kind: 'hit', ...whoOf(place), smash, x: ball.x, y: ball.y });
    wobble(b, smash ? 0.36 : 0.28); b.swayV += (ball.vx > 0 ? -1 : 1) * 2.5;
    if (cfg.isBot[place]) pickPlan(m, place, cfg, rng);
    if (m.touches[idx] > touchLimit(cfg, idx)) {
      m.stats.faults[idx]++;
      pointFor(m, opp(idx), cfg, out, 'touches', true);
    }
  }
}
