import { describe, expect, it } from 'vitest';
import { ACTOR_TICKS_PER_SECOND, ARENA_ACTORS, WAVE_BREAK_SECONDS } from '../../../src/config/arena-actors';
import { ARENAS, type Arena } from '../../../src/config/arenas';
import { actorTurn } from '../../../src/fx/arena-actors';
import { updateGimmicks } from '../../../src/fx/gimmicks';
import { FIRST_SCENERY_TICK, resetScenery, sceneryDraws, type SceneryDraw } from '../../../src/fx/scenery-plan';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';

const fx = { gimmicks: true, sea: true, particles: true };
const view = { x0: 0, x1: 800, y0: 0 };
const env = (arena: Arena | undefined, over: object = {}) => ({ arena, fx, view, ...over });

/** Runs the decor for `ticks` ticks and records which actors are on screen after each tick. */
function run(arena: Arena, seed: number, ticks: number, over: object = {}) {
  const st = createFxState(), rng = seededRng(7);
  resetScenery(st.scenery, seed);
  const seen: string[][] = [];
  for (let i = 0; i < ticks; i++) {
    updateGimmicks(st, rng, env(arena, over));
    seen.push(st.actors.map(a => a.id));
  }
  return { st, seen };
}

describe('arena actors take their turns from the scenery plan', () => {
  it('names an actor only in arenas that have one, and only for some entries', () => {
    const draws = [...Array(400).keys()].map(i => ({ index: i, seed: (i * 2654435761) >>> 0 }));
    for (const arena of ARENAS.filter(a => a !== 'stadium')) {
      const turns = draws.map(d => actorTurn(arena, d));
      if (!ARENA_ACTORS[arena]) expect(turns.every(t => t === null), arena).toBe(true);
      else {
        const given = turns.filter(Boolean).length;
        expect(given, arena).toBeGreaterThan(100);
        expect(given, arena).toBeLessThan(300);
        for (const def of ARENA_ACTORS[arena]!) expect(turns, `${arena} ${def.id}`).toContain(def.id);
      }
    }
  });

  it('2942 leaves a long break between two crowd waves, whatever the seed', () => {
    const length = ARENA_ACTORS.stadium![0]!.seconds;
    let waves = 0, seconds = 0;
    for (let seed = 1; seed <= 200; seed++) {
      let last = -Infinity;
      for (const d of sceneryDraws(seed * 7919)) {
        if (d.index >= 100) { seconds += d.atTick / ACTOR_TICKS_PER_SECOND; break; }
        if (actorTurn('stadium', d) !== 'wave') continue;
        const at = d.atTick / ACTOR_TICKS_PER_SECOND;
        expect(at - last - length, `seed ${seed}, entry ${d.index}`).toBeGreaterThanOrEqual(WAVE_BREAK_SECONDS);
        last = at; waves++;
      }
    }
    expect(seconds / waves, 'mean seconds between two waves').toBeGreaterThan(150);
    expect(seconds / waves, 'the wave still comes').toBeLessThan(300);
  });

  it('2942 answers for one entry alone, so a device that joins late shows the same wave', () => {
    const all = [...Array(60)].map((_, i) => i), draws = sceneryDraws(4242), list = all.map(() => draws.next().value);
    expect(list.slice(30).map(d => actorTurn('stadium', d))).toEqual(list.map(d => actorTurn('stadium', d)).slice(30));
    expect(list.some(d => actorTurn('stadium', d) === 'wave')).toBe(true);
  });

  it('covers the actors the first look called out', () => {
    const ids = Object.values(ARENA_ACTORS).flatMap(list => list!.map(a => a.id));
    for (const id of ['train', 'rover', 'wave', 'toucan', 'skier', 'cableCar', 'hayBale']) expect(ids).toContain(id);
  });

  it('keeps every arena with actors empty before the first plan entry and between turns', () => {
    for (const arena of ARENAS.filter(a => ARENA_ACTORS[a])) {
      const { seen } = run(arena, 12345, 60 * (arena === 'stadium' ? 600 : 140));
      expect(seen.slice(0, FIRST_SCENERY_TICK - 1).every(s => s.length === 0), `${arena} early`).toBe(true);
      const idle = seen.filter(s => s.length === 0).length;
      expect(idle / seen.length, `${arena} idle share`).toBeGreaterThan(0.3);
      expect(seen.some(s => s.length > 0), `${arena} has a turn`).toBe(true);
    }
  });

  it('starts a turn on the tick of a plan entry and ends it after its length', () => {
    const arena: Arena = 'city', seed = 99;
    let entry: SceneryDraw | undefined;
    for (const d of sceneryDraws(seed)) if (d.index >= 40 || (entry = actorTurn(arena, d) ? d : undefined)) break;
    expect(entry).toBeTruthy();
    const { seen } = run(arena, seed, entry!.atTick + 60 * 20);
    const first = seen.findIndex(s => s.length > 0);
    expect(first + 1).toBeGreaterThanOrEqual(entry!.atTick);
    expect(first + 1).toBeLessThanOrEqual(entry!.atTick + 1);
    const length = ARENA_ACTORS.city![0]!.seconds * ACTOR_TICKS_PER_SECOND;
    let end = first;
    while (end < seen.length && seen[end]!.length > 0) end++;
    expect(end - first).toBeGreaterThanOrEqual(length - 2);
    expect(end - first).toBeLessThanOrEqual(length);
  });

  it('gives two devices with one seed the same turns', () => {
    const a = run('snow', 4242, 60 * 120).seen, b = run('snow', 4242, 60 * 120).seen;
    expect(a).toEqual(b);
    expect(run('snow', 4243, 60 * 120).seen).not.toEqual(a);
  });

  it('shows no actor with the gimmicks setting off, in reduced motion, or without an arena', () => {
    const off = run('canyon', 5, 60 * 120, { fx: { ...fx, gimmicks: false } });
    expect(off.seen.every(s => s.length === 0)).toBe(true);
    const reduced = run('canyon', 5, 60 * 120, { reducedMotion: true });
    expect(reduced.seen.every(s => s.length === 0)).toBe(true);
    const home = createFxState(), rng = seededRng(1);
    resetScenery(home.scenery, 5);
    for (let i = 0; i < 60 * 120; i++) updateGimmicks(home, rng, env(undefined));
    expect(home.actors).toEqual([]);
  });

  it('clears running actors when the gimmicks are switched off', () => {
    const { st } = run('moon', 77, 60 * 100);
    st.actors.push({ id: 'rover', t: 5 });
    updateGimmicks(st, seededRng(1), env('moon', { fx: { ...fx, gimmicks: false } }));
    expect(st.actors).toEqual([]);
  });

  it('never runs the same actor twice at once', () => {
    for (const arena of ['jungle', 'snow'] as const) {
      const { seen } = run(arena, 31, 60 * 600);
      for (const s of seen) expect(new Set(s).size).toBe(s.length);
    }
  });
});

describe('actors and match boundaries', () => {
  it('drops a running actor when the scenery restarts for a rematch', async () => {
    const { restartScenery } = await import('../../../src/fx/scenery-plan');
    const st = createFxState();
    st.actors.push({ id: 'train', t: 100 });
    restartScenery(st, 777);
    expect(st.actors).toEqual([]);
    expect(st.scenery.seed).toBe(777);
    expect(st.scenery.tick).toBe(0);
  });

  it('ends an actor that does not belong to the arena, and one without an arena', () => {
    const rng = seededRng(1);
    const a = createFxState(), b = createFxState();
    resetScenery(a.scenery, 1); resetScenery(b.scenery, 1);
    a.actors.push({ id: 'train', t: 1 });
    b.actors.push({ id: 'rover', t: 1 });
    updateGimmicks(a, rng, env('moon'));   // the train has no length in the moon arena
    updateGimmicks(b, rng, env(undefined));
    expect(a.actors).toEqual([]);
    expect(b.actors).toEqual([]);
    const c = createFxState();
    resetScenery(c.scenery, 1);
    c.actors.push({ id: 'rover', t: 1 });
    updateGimmicks(c, rng, env('moon'));
    expect(c.actors).toEqual([{ id: 'rover', t: 2 }]);
  });
});
