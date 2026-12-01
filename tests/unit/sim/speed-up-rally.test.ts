/** Custom rule speed-up rally (#1697): every touch of a rally makes the next hit faster, up to a limit. */
import { describe, expect, it } from 'vitest';
import { BLOB_R_UP, BLOB_UP_Y, BLOB_R_LOW, BLOB_LOW_Y, GROUND, NET_W } from '../../../src/config/constants';
import { CUSTOM_CHOICES, type CustomRules } from '../../../src/config/rules';
import { blobBallCollision } from '../../../src/sim/collision';
import { hypot } from '../../../src/sim/math';
import { seededRng } from '../../../src/sim/rng';
import { rallyFactor } from '../../../src/sim/side';
import type { SimEvent } from '../../../src/sim/events';
import { botPlay, config, fresh } from './modifier-support';

const on = { speedup: true } as Partial<CustomRules>;
/** Speed of the ball right after a hit that is touch number `touches` of the rally. */
function afterHit(mod: Partial<CustomRules>, touches: number, out: SimEvent[] = []): number {
  const m = fresh(), b = m.blobs[0];
  Object.assign(m.ball, { x: b.x, y: GROUND - BLOB_UP_Y - BLOB_R_UP - 10, vx: 0, vy: 5 });
  m.stats.rally = touches - 1;
  blobBallCollision(m, 0, config(mod), seededRng(1), out);
  return hypot(m.ball.vx, m.ball.vy);
}

describe('#1697 speed-up rally', () => {
  it('is an on/off rule', () => { expect((CUSTOM_CHOICES as Record<string, unknown>).speedup).toEqual([false, true]); });
  it('adds 5 % of the first hit per touch, up to double speed', () => {
    const first = afterHit(on, 1);
    expect(afterHit(on, 1)).toBeCloseTo(afterHit({}, 1));
    expect(afterHit(on, 2)).toBeCloseTo(first * 1.05);
    expect(afterHit(on, 11)).toBeCloseTo(first * 1.5);
    expect(afterHit(on, 21)).toBeCloseTo(first * 2);
    expect(afterHit(on, 60)).toBeCloseTo(first * 2);
    expect(rallyFactor(1000)).toBe(2);
  });
  it('a long rally is wild, not a string of smashes', () => {
    const out: SimEvent[] = [];
    afterHit(on, 15, out);
    expect(out.filter(e => e.kind === 'hit' && e.smash)).toEqual([]);
  });
  it('does nothing while off', () => { expect(afterHit({}, 15)).toBeCloseTo(afterHit({}, 1)); });
  it('the capped ball cannot cross a wobble or the net in one tick, at the most extreme rules', () => {
    // Fastest hit: bouncy ball, double speed, a wobble running and jumping into the ball.
    const mod = { speedup: true, bounce: 1.2 } as Partial<CustomRules>;
    const fastest = afterHit(mod, 60) + 0.3 * 5.46 + 0.25 * 18;
    // Smallest targets: a small wobble against the mini ball; the net with the mini ball.
    const ballR = 28 * 0.7;
    const wobbleReach = Math.min((BLOB_R_UP * 0.75 + ballR), (BLOB_R_LOW * 0.75 + ballR));
    const netReach = NET_W / 2 + ballR;
    expect(fastest + 2 * 5.46).toBeLessThan(2 * wobbleReach);
    expect(fastest).toBeLessThan(2 * netReach);
    expect(BLOB_LOW_Y).toBeGreaterThan(0);
  });
  it.each([0, 1, 2])('bots still return balls at level %i', level => {
    const base = botPlay({}, level), got = botPlay(on, level);
    console.log(`speed-up level ${level}: touches/point ${got.toFixed(2)} (default ${base.toFixed(2)})`);
    expect(got).toBeGreaterThan(base * 0.6);
  });
});
