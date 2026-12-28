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
const START: ExtraMatch = { identity: 1, points: 0, target: 15, over: false, ballX: 400, smashes: 0, setBreak: 0, scorer: undefined };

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

describe('the prairie dogs', () => {
  it('duck after a smash, but a smash never brings them out', () => {
    const { st, env, tick } = world('canyon');
    tick(10); env.match = { ...START, smashes: 1 }; tick(5);
    expect(st.extra).toMatchObject({ turn: -1, smash: -1 });
    Object.assign(st.extra!, { turn: 200, end: 738 }); env.match = { ...START, smashes: 2 }; tick();
    expect(st.extra!.smash).toBe(0);
    tick(10);
    expect(st.extra!.smash).toBe(10);
  });
  it('answer a tap one by one', () => {
    const { st, tick } = world('canyon');
    tick(); Object.assign(st.extra!, { turn: 200, end: 738 });
    expect(tapExtra(st, 1)).toBe(true);
    expect(tapExtra(st, 1)).toBe(false);
    expect(tapExtra(st, 2)).toBe(true);
    tick(127);
    expect(st.extra!.ducks).toEqual([-1, -1, -1]);
  });
});

describe('when the plan brings a visitor', () => {
  it('sends the prairie dogs down at once, from where they are', () => {
    const { st, tick } = world('canyon');
    tick(); Object.assign(st.extra!, { turn: 200, end: 738 });
    leaveScene(st);
    expect(st.extra!.turn).toBe(200);
    tick(59);
    expect(st.extra!.turn).toBe(-1);
  });
  it('ends a turn of the prairie dogs that shows none of them yet', () => {
    const { st, tick } = world('canyon');
    tick(); Object.assign(st.extra!, { turn: 10, end: 738 });
    leaveScene(st); tick();
    expect(st.extra!.turn).toBe(-1);
  });
});

describe('the dragon', () => {
  it('comes at most twice in a match, and again in a new one', () => {
    for (const seed of [1, 2, 3]) expect(turns('lake', seed, 15).list).toHaveLength(2);
    const { st, env, tick } = world('lake');
    tick(); st.extra!.turns = 2; st.extra!.wait = 0; tick(2 * 60 * SECOND);
    expect(st.extra!.turn).toBe(-1);
    env.match = { ...START, identity: 2 }; tick();
    expect(st.extra).toMatchObject({ turns: 0, wait: 60 * SECOND - 1 });
  });
  it('comes up at once after a tap on the lily, and only then answers', () => {
    const { st, tick } = world('lake');
    tick();
    expect(tapExtra(st)).toBe(false);
    Object.assign(st.extra!, { turn: 120, end: 690 });
    expect(tapExtra(st)).toBe(true);
    expect(st.extra).toMatchObject({ turn: 324, stop: 120 });
    expect(tapExtra(st)).toBe(false);
  });
  it('dives when the plan brings a visitor, and a tap does not call it back', () => {
    const { st, tick } = world('lake');
    tick(); Object.assign(st.extra!, { turn: 120, end: 690 });
    leaveScene(st);
    expect(tapExtra(st)).toBe(false);
    tick(90);
    expect(st.extra).toMatchObject({ turn: -1, turns: 1 });
  });
});

describe('the stadium', () => {
  const wide = { x0: -249, x1: 1049, y0: 0 }, upright = { x0: 0, x1: 800, y0: 0 };
  it('sends the bird more often than the crowd wave, and in every match of three minutes or more', () => {
    for (const view of [wide, upright]) {
      let waves = 0, birds = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const { st, env, tick } = world('stadium', seed);
        env.view = view;
        let wave = false, bird = false, visits = 0;
        for (let i = 0; i < 3 * 60 * SECOND; i++) {
          tick();
          const w = st.actors.length > 0, b = st.extra!.turn >= 0;
          if (w && !wave) waves++;
          if (b && !bird) visits++;
          wave = w; bird = b;
        }
        expect(visits).toBeGreaterThan(0);
        birds += visits;
      }
      expect(birds).toBeGreaterThan(waves);
    }
  });
  it('sends the sweeper once per set break, only where the screen has a strip beside the court', () => {
    for (const [view, call] of [[wide, 0], [{ ...wide, x0: -150 }, 0], [{ ...wide, x0: -149 }, -1], [upright, -1]] as const) {
      const { st, env, tick } = world('stadium');
      env.view = view; tick(); env.match = { ...START, setBreak: 1 }; tick();
      expect(st.extra!.call).toBe(call);
      tick(690);
      expect(st.extra!.call).toBe(-1);
    }
  });
  it('keeps the bird and the sweeper apart', () => {
    const { st, env, tick } = world('stadium');
    env.view = wide; tick(); Object.assign(st.extra!, { turn: 100, end: 690 });
    env.match = { ...START, setBreak: 1 }; tick();
    expect(st.extra!.call).toBe(-1);
    const other = world('stadium');
    other.env.view = wide; other.tick(); other.env.match = { ...START, setBreak: 1 }; other.tick(); other.st.extra!.wait = 0; other.tick(300);
    expect(other.st.extra).toMatchObject({ turn: -1, call: 300 });
  });
  it('waits two to three minutes after the sweeper before the bird comes alone', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { st, env, tick } = world('stadium', seed);
      env.view = wide; tick(); env.match = { ...START, setBreak: 1 }; tick();
      expect(st.extra!.call).toBe(0);
      st.extra!.wait = 0; tick(690);
      expect(st.extra).toMatchObject({ call: -1, turn: -1 });
      expect(st.extra!.wait).toBeGreaterThanOrEqual(120 * SECOND - 1);
      expect(st.extra!.wait).toBeLessThanOrEqual(180 * SECOND);
    }
  });
  it('lets the sweeper come only when no wave runs or starts while it is out', () => {
    let came = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { st, env, tick } = world('stadium', seed);
      env.view = wide; tick(100 * SECOND + seed * 97);
      env.match = { ...START, setBreak: 1 }; tick();
      if (st.extra!.call < 0) continue;
      came++;
      for (let i = 0; i < 689; i++) { expect(st.actors).toHaveLength(0); tick(); }
    }
    expect(came).toBeGreaterThan(30);
  });
  it('answers a tap on the bird and on the sweeper, and nothing when both are away', () => {
    const { st, tick } = world('stadium');
    tick(); expect(tapExtra(st)).toBe(false);
    for (const out of [{ turn: 100, end: 690, call: -1 }, { turn: -1, call: 100 }]) {
      Object.assign(st.extra!, { tap: -1, ...out });
      expect(tapExtra(st)).toBe(true);
      expect(tapExtra(st)).toBe(false);
    }
  });
  it('shows neither with reduced motion', () => {
    const { st, env, tick } = world('stadium');
    env.view = wide; env.reducedMotion = true; tick(5 * 60 * SECOND);
    env.match = { ...START, setBreak: 1 }; tick();
    expect(st.extra).toMatchObject({ turn: -1, call: -1, turns: 0 });
  });
});

describe('the lighthouse keeper', () => {
  it('pulls out the next thing after a turn and after a tap', () => {
    const { st, tick } = world('cove');
    tick(); Object.assign(st.extra!, { turn: 0, end: 318 });
    expect(tapExtra(st)).toBe(false);
    tick(318);
    expect(st.extra).toMatchObject({ turn: -1, turns: 1 });
    expect(tapExtra(st)).toBe(true);
    expect(tapExtra(st)).toBe(false);
    tick(276);
    expect(st.extra).toMatchObject({ tap: -1, turns: 2 });
  });
  it('starts no turn while the answer to a tap runs', () => {
    const { st, tick } = world('cove');
    tick(); tapExtra(st); st.extra!.wait = 0; tick(100);
    expect(st.extra).toMatchObject({ turn: -1, tap: 100 });
  });
  it('answers a tap with reduced motion, but never fishes by itself', () => {
    const { st, env, tick } = world('cove');
    env.reducedMotion = true; tick(10 * 60 * SECOND);
    expect(st.extra).toMatchObject({ turn: -1, turns: 0 });
    expect(tapExtra(st)).toBe(true);
  });
  it('throws the catch back when the plan brings a visitor', () => {
    const { st, tick } = world('cove');
    tick(); Object.assign(st.extra!, { turn: 150, end: 318 });
    leaveScene(st); tick(84);
    expect(st.extra!.turn).toBe(-1);
  });
});

describe('the cuckoo', () => {
  it('calls the number of the set in the set break, once per break, and not when it joins one', () => {
    const { st, env, tick } = world('snow');
    env.match = { ...START, setBreak: 1 }; tick(3);
    expect(st.extra!.call).toBe(-1);
    env.match = { ...START }; tick();
    env.match = { ...START, setBreak: 2 }; tick();
    expect(st.extra).toMatchObject({ call: 0, calls: 2 });
    tick(300);
    expect(st.extra!.call).toBe(-1);
  });
  it('calls once when the game is paused in the set break, and again in a new match', () => {
    const { st, env, tick } = world('snow');
    tick(); env.match = { ...START, setBreak: 1 }; tick(200);
    env.match = { ...START }; tick(30);   // the pause menu: no set break
    env.match = { ...START, setBreak: 1 }; tick();
    expect(st.extra!.call).toBe(-1);
    env.match = { ...START, identity: 2 }; tick();
    env.match = { ...START, identity: 2, setBreak: 1 }; tick();
    expect(st.extra).toMatchObject({ call: 0, calls: 1 });
  });
  it('is the only figure that the set break calls: the others answer a tap, and a running answer goes on', () => {
    for (const arena of ['city', 'moon', 'jungle', 'cove'] as const) {
      const { st, env, tick } = world(arena);
      tick(); expect(tapExtra(st), arena).toBe(true); tick(10);
      env.match = { ...START, setBreak: 1 }; tick();
      expect(st.extra, arena).toMatchObject({ call: -1, tap: 11 });
      tick(ARENA_EXTRAS[arena]!.tapSeconds * SECOND);
      expect(st.extra!.tap, arena).toBe(-1);
      expect(tapExtra(st), arena).toBe(true);
    }
  });
  it('ignores a tap while it calls, and stays in with reduced motion', () => {
    const { st, env, tick } = world('snow');
    tick(); env.match = { ...START, setBreak: 1 }; tick();
    expect(tapExtra(st)).toBe(false);
    const quiet = world('snow');
    quiet.env.reducedMotion = true; quiet.tick(); quiet.env.match = { ...START, setBreak: 1 }; quiet.tick();
    expect(quiet.st.extra!.call).toBe(-1);
  });
});

describe('the chameleon', () => {
  it('turns to the colour of the scorer and keeps it', () => {
    const { st, env, tick } = world('jungle');
    tick();
    expect(st.extra!.to).toBeUndefined();
    env.match = { ...START, scorer: '#112233' }; tick(40);
    expect(st.extra).toMatchObject({ from: undefined, to: '#112233', tint: 39 });
    tick(200);
    expect(st.extra!.tint).toBe(78);
    env.match = { ...START, scorer: '#445566' }; tick();
    expect(st.extra).toMatchObject({ from: '#112233', to: '#445566', tint: 0 });
  });
  it('has the colour at once with reduced motion and for a player who joins late', () => {
    const { st, env, tick } = world('jungle');
    env.match = { ...START, scorer: '#112233' }; tick();
    expect(st.extra).toMatchObject({ to: '#112233', tint: 78 });
    env.reducedMotion = true; env.match = { ...START, scorer: '#445566' }; tick();
    expect(st.extra).toMatchObject({ to: '#445566', tint: 78 });
  });
});
