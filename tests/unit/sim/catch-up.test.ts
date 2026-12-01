/** Custom rule catch-up (#1696): the leader's wobble runs slower, step by step with the lead. */
import { describe, expect, it } from 'vitest';
import { CUSTOM_CHOICES, type CustomRules } from '../../../src/config/rules';
import { BLOB_SPEED } from '../../../src/config/constants';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { IDLE, botPlay, config, fresh } from './modifier-support';

const on = { catchup: true } as Partial<CustomRules>;
/** Run speed of side 0 while it holds "left" at the given score. */
function speed(mod: Partial<CustomRules>, scores: [number, number], side: 0 | 1 = 0): number {
  const m = fresh(); m.score = scores; m.phase = 'serve'; m.timer = 100;
  const left = { ...IDLE, left: true };
  stepMatch(m, { ...config(mod), isBot: [false, false] }, [left, left], seededRng(1));
  return Math.abs(m.blobs[side].vx) / BLOB_SPEED;
}

describe('#1696 catch-up', () => {
  it('is an on/off rule', () => { expect((CUSTOM_CHOICES as Record<string, unknown>).catchup).toEqual([false, true]); });
  it('slows the leader 5 % per point of lead, to at most 25 %', () => {
    expect(speed(on, [1, 0])).toBeCloseTo(0.95);
    expect(speed(on, [4, 1])).toBeCloseTo(0.85);
    expect(speed(on, [12, 0])).toBeCloseTo(0.75);
    expect(speed(on, [0, 2], 1)).toBeCloseTo(0.9);
  });
  it('never slows the side behind or a level side, and eases as the lead shrinks', () => {
    expect(speed(on, [4, 1], 1)).toBeCloseTo(1);
    expect(speed(on, [3, 3])).toBeCloseTo(1);
    expect(speed(on, [4, 3])).toBeCloseTo(0.95);
  });
  it('does nothing while off', () => { expect(speed({}, [9, 0])).toBeCloseTo(1); });
  it.each([0, 1, 2])('bots still return balls at level %i', level => {
    const base = botPlay({}, level), got = botPlay(on, level);
    console.log(`catch-up level ${level}: touches/point ${got.toFixed(2)} (default ${base.toFixed(2)})`);
    expect(got).toBeGreaterThan(base * 0.6);
  });
});
