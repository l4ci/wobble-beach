import { describe, expect, it } from 'vitest';
import { THEME_WEEK_IDS } from '../../../src/config/sky';
import { resolveSceneryType, sceneryChecksum, sceneryDraws, sceneryFrom, sceneryPlan, type SceneryEnv } from '../../../src/fx/scenery-plan';

const DAY: SceneryEnv = { night: false, seasons: [] };
const first = (seed: number, env: SceneryEnv = DAY, n = 200) => { const out = []; for (const e of sceneryPlan(seed, env)) { if (out.length >= n) break; out.push(e); } return out; };

describe('sceneryPlan', () => {
  it('yields identical entries for the same seed and env', () => {
    expect(first(279)).toEqual(first(279));
    expect(first(279, { night: true, seasons: ['halloween'] })).toEqual(first(279, { night: true, seasons: ['halloween'] }));
  });
  it('differs between seeds within the first few entries', () => {
    const a = first(1, DAY, 5), b = first(2, DAY, 5);
    expect(a.map(e => [e.atTick, e.type, e.seed])).not.toEqual(b.map(e => [e.atTick, e.type, e.seed]));
  });
  it('starts at tick 600 and keeps a 14–28 second gap with consecutive indexes', () => {
    const plan = first(123456, DAY, 50);
    expect(plan[0]!.atTick).toBe(600);
    plan.forEach((e, i) => {
      expect(e.index).toBe(i);
      if (i > 0) { expect(e.atTick - plan[i - 1]!.atTick).toBeGreaterThanOrEqual(840); expect(e.atTick - plan[i - 1]!.atTick).toBeLessThanOrEqual(1680); }
    });
  });
  it('applies night before season swaps without moving ticks or consuming draws', () => {
    const day = first(7, DAY, 60), night = first(7, { night: true, seasons: [] }, 60);
    expect(night.map(e => e.atTick)).toEqual(day.map(e => e.atTick));
    expect(night.map(e => e.dir)).toEqual(day.map(e => e.dir));
    expect(night.map(e => e.seed)).toEqual(day.map(e => e.seed));
    expect(resolveSceneryType('gulls', { night: true, seasons: [] })).toEqual({ type: 'bats', plainType: 'bats' });
    expect(resolveSceneryType('gulls', { night: true, seasons: ['midsummer'] })).toEqual({ type: 'fireflies', plainType: 'bats' });   // the season swap sees the night swap's result
    expect(resolveSceneryType('gulls', { night: false, seasons: ['valentine'] })).toEqual({ type: 'heartBirds', plainType: 'gulls' });
  });
  it('a theme week changes no scenery (#2950)', () => {
    for (const night of [false, true]) for (const week of THEME_WEEK_IDS)
      expect(first(7, { night, seasons: [week] }), week).toEqual(first(7, { night, seasons: [] }));
  });
  it('depends on nothing but seed and env: the draw stream does not change with env', () => {
    const a = [...Array(20)].map(() => 0), it = sceneryDraws(42);
    for (let i = 0; i < a.length; i++) a[i] = it.next().value.atTick;
    expect(first(42, { night: true, seasons: ['winter'] }, 20).map(e => e.atTick)).toEqual(a);
  });
  it('derives the scenery seed from the match seed', () => {
    expect(sceneryFrom(4242)).toBe(sceneryFrom(4242));
    expect(sceneryFrom(4242)).not.toBe(4242);
    expect(sceneryFrom(4242)).toBeGreaterThanOrEqual(0);
  });
  it('has a checksum that is stable for a seed and env, and differs across seeds and skies', () => {
    const c = sceneryChecksum(279, DAY, 200);
    expect(sceneryChecksum(279, DAY, 200)).toBe(c);
    expect(sceneryChecksum(280, DAY, 200)).not.toBe(c);
    expect(sceneryChecksum(279, { night: true, seasons: [] }, 200)).not.toBe(c);
  });
});
