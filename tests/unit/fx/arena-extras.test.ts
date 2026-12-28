import { describe, expect, it } from 'vitest';
import { ARENA_EXTRAS, EXTRA_TICKS_PER_SECOND, flowerStep, type ExtraMatch } from '../../../src/config/arena-extras';
import { ARENAS, type Arena } from '../../../src/config/arenas';
import { leaveScene, tapExtra } from '../../../src/fx/arena-extras';
import { updateGimmicks, type GimmickEnv } from '../../../src/fx/gimmicks';
import { restartScenery } from '../../../src/fx/scenery-plan';
import { createFxState } from '../../../src/fx/state';
import { shownFx, visibleFeatures } from '../../../src/profile/features';
import { seededRng } from '../../../src/sim/rng';

const SECOND = EXTRA_TICKS_PER_SECOND;
const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: true };
const START: ExtraMatch = { identity: 1, points: 0, target: 15, over: false, ballX: 400 };

function world(arena: Arena, seed = 7) {
  const st = createFxState(), rng = seededRng(seed);
  restartScenery(st, seed);
  const env: GimmickEnv = { arena, shown: arena, fx: FX, view: { x0: -150, x1: 950, y0: 0 }, match: { ...START } };
  return { st, env, rng, tick: (ticks = 1) => { for (let i = 0; i < ticks; i++) updateGimmicks(st, rng, env); } };
}
/** Start and end of every turn in `minutes`, in ticks of the match. */
function turns(arena: Arena, seed: number, minutes: number) {
  const { st, tick } = world(arena, seed), list: { from: number; to: number }[] = [];
  let running = false, crowded = 0;
  for (let i = 0; i < minutes * 60 * SECOND; i++) {
    tick();
    const now = (st.extra?.turn ?? -1) >= 0;
    if (now && !running) list.push({ from: i, to: i });
    if (now) { list.at(-1)!.to = i; if (st.gimmicks.length || st.actors.length) crowded++; }
    running = now;
  }
  return { list, crowded };
}
/** The planned scenery that one arena shows, tick by tick. `jump`: ticks that the match tick skips on every tick of a cat turn, as online after late inputs. */
function shownPlan(match: ExtraMatch | undefined, seed: number, jump?: { at: Set<number>; ticks: number }) {
  const { st, env, tick, rng } = world('city', seed), seen: string[] = [];
  env.match = match;
  let before = '', now0 = 0;
  for (let i = 0; i < 10 * 60 * SECOND; i++) {
    if (jump) { now0 += jump.at.has(i) ? jump.ticks : 1; updateGimmicks(st, rng, env, now0); } else tick();
    const now = [...st.actors.map(a => a.id), ...st.gimmicks.map(g => g.type)].join();
    if (now !== before) seen.push(`${i} ${now}`);
    before = now;
  }
  return seen;
}

describe('a turn that starts by itself', () => {
  const runs = Array.from({ length: 40 }, (_, seed) => turns('city', seed + 1, 12));

  it('waits a minute after the start and two minutes between two turns', () => {
    for (const { list } of runs) {
      expect(list.length).toBeGreaterThanOrEqual(2);
      expect(list[0]!.from).toBeGreaterThanOrEqual(60 * SECOND - 1);
      for (let i = 1; i < list.length; i++) expect(list[i]!.from - list[i - 1]!.to).toBeGreaterThanOrEqual(120 * SECOND);
    }
  });
  it('runs its full length in local play: a planned entry that shows nothing does not end it', () => {
    const lengths = runs.flatMap(({ list }) => list.filter(t => t.to < 12 * 60 * SECOND - 1).map(t => t.to - t.from + 1));
    expect(lengths.length).toBeGreaterThan(100);
    expect(new Set(lengths)).toEqual(new Set([756]));
  });
  it('comes about every two to three minutes', () => {
    const gaps = runs.flatMap(({ list }) => list.slice(1).map((t, i) => t.from - list[i]!.to)).sort((a, b) => a - b);
    expect(gaps[Math.floor(gaps.length / 2)]! / SECOND).toBeLessThan(190);
  });
  it('never shares the scene with an actor or a gimmick', () => {
    expect(runs.reduce((sum, r) => sum + r.crowded, 0)).toBe(0);
  });
  it('takes nothing away from the scenery plan, so both players of an online match keep the same scenery', () => {
    for (const seed of [1, 2, 3, 4, 5]) expect(shownPlan({ ...START }, seed)).toEqual(shownPlan(undefined, seed));
  });
  it('gives way to the plan when the match tick jumps during a turn', () => {
    let met = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { st, env, rng } = world('city', seed), at = new Set<number>();
      let now = 0;
      for (let i = 0; i < 10 * 60 * SECOND; i++) {
        const turning = (st.extra?.turn ?? -1) >= 0;
        if (turning) at.add(i);
        updateGimmicks(st, rng, env, now += turning ? 8 : 1);
        if (turning && (st.gimmicks.length || st.actors.length)) met++;
      }
      expect(shownPlan({ ...START }, seed, { at, ticks: 8 })).toEqual(shownPlan(undefined, seed, { at, ticks: 8 }));
    }
    expect(met).toBeGreaterThan(0);
  });
  it('ends early without a jump of the cat: asleep where it lies, or after the walk', () => {
    for (const [turn, end, turns] of [[100, 101, 0], [300, 480, 1], [600, 601, 1]] as const) {
      const { st, tick } = world('city');
      tick(); Object.assign(st.extra!, { turn, end: 756 });
      leaveScene(st);
      tick(end - turn - 1);
      expect(st.extra!.turn).toBe(end - 1);
      tick();
      expect(st.extra).toMatchObject({ turn: -1, turns });
    }
  });
});

describe('when an extra stays away', () => {
  it('has no state with the gimmicks off, in Purist, outside a match and in an arena without an extra', () => {
    const on = world('city');
    on.tick();
    expect(on.st.extra?.id).toBe('cat');
    on.env.fx = { ...FX, gimmicks: false }; on.tick();
    expect(on.st.extra).toBeNull();
    on.env.fx = FX; on.tick();
    expect(on.st.extra?.id).toBe('cat');
    on.env.fx = shownFx(FX, visibleFeatures({ purist: true })); on.tick();
    expect(on.st.extra).toBeNull();
    on.env.fx = FX; on.env.match = undefined; on.tick();
    expect(on.st.extra).toBeNull();
    const beach = world('beach'); beach.tick();
    expect(beach.st.extra).toBeNull();
    expect(ARENAS.filter(a => ARENA_EXTRAS[a])).not.toContain('beach');
  });
  it('takes no turn with reduced motion', () => {
    const { st, env, tick } = world('city');
    env.reducedMotion = true;
    for (let i = 0; i < 600; i++) { tick(SECOND); expect(st.extra?.turn).toBe(-1); }
  });
  it('starts afresh in a rematch', () => {
    const { st, env, tick } = world('city');
    let guard = 0;
    while ((st.extra?.turn ?? -1) < 0 && guard++ < 6 * 60 * SECOND) tick();
    expect(st.extra?.turn).toBeGreaterThanOrEqual(0);
    env.match = { ...START, identity: 2 }; tick();
    expect(st.extra).toMatchObject({ match: 2, turn: -1, turns: 0, step: 0 });
    expect(st.extra!.wait).toBeGreaterThan(59 * SECOND);
  });
});

describe('a tap', () => {
  it('counts once until its answer is over', () => {
    const { st, tick } = world('city');
    expect(tapExtra(st)).toBe(false);
    tick();
    expect(tapExtra(st)).toBe(true);
    tick(2 * SECOND);
    expect(tapExtra(st)).toBe(false);
    tick(SECOND);
    expect(tapExtra(st)).toBe(true);
  });
  it('stops the walk of the cat for its hop', () => {
    const { st, tick } = world('city');
    tick(); Object.assign(st.extra!, { turn: 300, end: 756 }); tapExtra(st);
    tick(29);
    expect(st.extra!.turn).toBe(300);
    tick(2);
    expect(st.extra!.turn).toBe(302);
  });
});

describe('moon flower', () => {
  const at = (target: number) => [1, 2, 3].map(step => {
    let points = 0;
    while (flowerStep({ points, target, over: false }) < step && points < 200) points++;
    return points;
  });
  it('follows the share of the points of the set', () => {
    expect(at(15)).toEqual([3, 8, 14]);
    expect(at(10)).toEqual([2, 5, 9]);
    expect(at(25)).toEqual([5, 13, 23]);
  });
  it('is a seed until the first point, also in a very short set', () => {
    for (const target of [1, 2, 3, 5]) expect(flowerStep({ points: 0, target, over: false })).toBe(0);
    expect(at(3)[0]).toBe(1);
  });
  it('opens only at the end of the match', () => {
    expect(flowerStep({ points: 60, target: 15, over: false })).toBe(3);
    expect(flowerStep({ points: 4, target: 15, over: true })).toBe(4);
  });
  it('grows slowly, never goes back at a new set, and opens', () => {
    const { st, env, tick } = world('moon');
    tick();
    env.match!.points = 8; tick(SECOND / 2);
    expect(st.extra!.step).toBeGreaterThan(0.4);
    expect(st.extra!.step).toBeLessThan(0.6);
    tick(2 * SECOND);
    expect(st.extra!.step).toBe(2);
    env.match!.points = 0; tick(SECOND);
    expect(st.extra!.step).toBe(2);
    expect(st.extra!.opened).toBe(-1);
    env.match!.over = true; tick(3 * SECOND);
    expect(st.extra!.step).toBe(4);
    expect(st.extra!.opened).toBeGreaterThan(0);
  });
  it('jumps to its size with reduced motion and for someone who joins late', () => {
    const still = world('moon');
    still.env.reducedMotion = true; still.tick();
    still.env.match!.points = 14; still.tick();
    expect(still.st.extra!.step).toBe(3);
    const late = world('moon');
    late.env.match!.points = 8; late.tick();
    expect(late.st.extra!.step).toBe(2);
  });
});
