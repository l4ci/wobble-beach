import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Gimmick, type GimmickEnv, SEASON_SWAP, reactToLanding, spawnGimmick, updateGimmicks } from '../../../src/fx/gimmicks';
import { SPAWN_POOL } from '../../../src/fx/gimmicks/table';
import { createFxState } from '../../../src/fx/state';
import { resetScenery, sceneryDraws, sceneryPlan } from '../../../src/fx/scenery-plan';
import { queueDraw } from './scenery-helpers';
import { seededRng, sequenceRng } from '../../../src/sim/rng';

const flags = { gimmicks: true, sea: true, particles: true };
const view = { x0: 0, x1: 800, y0: 0 };

describe('gimmicks', () => {
  it('spawnGimmick with a fixed rand produces a deterministic gimmick', () => {
    const st = createFxState();
    // forced type 'plane': draws dir, y, v
    spawnGimmick(st, sequenceRng([0.2, 0.5, 0.5]), { fx: flags, view }, 'plane');
    expect(st.gimmicks).toHaveLength(1);
    const g = st.gimmicks[0]!;
    expect(g).toMatchObject({ type: 'plane', dir: 1, x: -120 });
    expect(g.y).toBeCloseTo(90);
    if (g.type !== 'plane') throw new Error('expected a plane');
    expect(g.v).toBeCloseTo(1.35);
  });
  it('updateGimmicks moves gimmicks by their velocity', () => {
    const st = createFxState();
    st.gimmicks.push({ type: 'plane', dir: -1, t: 0, x: 400, y: 80, v: 1.5, done: false });
    updateGimmicks(st, sequenceRng([]), { fx: flags, view });
    expect(st.gimmicks[0]!.x).toBeCloseTo(398.5);
    expect(st.gimmicks[0]!.t).toBe(1);
  });
  describe('seal snort puffs', () => {
    const seal = (snort: number, t: number): Extract<Gimmick, { type: 'seal' }> => ({ type: 'seal', dir: 1, t, x: 100, y: 580, snort, done: false });
    const tick = (st: ReturnType<typeof createFxState>, particles = true) =>
      updateGimmicks(st, sequenceRng([0.5, 0.5, 0.5, 0.5]), { fx: { ...flags, particles }, view });
    it('spawns a puff in the tick when the snort is active and t hits a multiple of 3', () => {
      const st = createFxState();
      st.scenery.hold = true;
      st.gimmicks.push(seal(40, 2)); // t becomes 3 in this tick
      tick(st);
      expect(st.particles).toHaveLength(1);
      expect(st.particles[0]).toMatchObject({ x: 132, y: 576, vx: 1.5, vy: -1, life: 14 });
    });
    it('spawns nothing off the 3-tick beat, without snort or with particles off', () => {
      const st = createFxState();
      st.scenery.hold = true;
      st.gimmicks.push(seal(40, 0), seal(0, 2));
      tick(st);
      expect(st.particles).toHaveLength(0);
      st.gimmicks.length = 0;
      st.gimmicks.push(seal(40, 2));
      tick(st, false);
      expect(st.particles).toHaveLength(0);
    });
    it('checks the snort after its decrement, like the old draw path that ran after the tick', () => {
      const st = createFxState();
      st.scenery.hold = true;
      st.gimmicks.push(seal(1, 2)); // last snort tick: 1 -> 0, no puff
      tick(st);
      expect(st.particles).toHaveLength(0);
      expect(st.gimmicks[0]).toMatchObject({ type: 'seal', snort: 0 });
      st.gimmicks.length = 0;
      st.gimmicks.push(seal(2, 2)); // 2 -> 1, still snorting: one puff
      tick(st);
      expect(st.particles).toHaveLength(1);
    });
  });
  describe('reactToLanding', () => {
    const castle = (x: number, fall = 0): Extract<Gimmick, { type: 'castle' }> => ({ type: 'castle', dir: 1, t: 0, x, y: 570, fall, done: false });
    it('topples a standing castle within 90px and sprays sand', () => {
      const st = createFxState();
      st.gimmicks.push(castle(300));
      reactToLanding(st, sequenceRng(new Array(400).fill(0.5)), true, 220);
      expect(st.gimmicks[0]).toMatchObject({ type: 'castle', fall: 1 });
      expect(st.particles.length).toBeGreaterThan(0);
    });
    it('ignores landings out of range and already fallen castles', () => {
      const st = createFxState();
      st.gimmicks.push(castle(300), castle(500, 10));
      reactToLanding(st, sequenceRng([]), true, 100);
      reactToLanding(st, sequenceRng([]), true, 500);
      expect(st.gimmicks).toMatchObject([{ type: 'castle', fall: 0 }, { type: 'castle', fall: 10 }]);
    });
    it('a castle then collapses over updateGimmicks ticks', () => {
      const st = createFxState();
      st.scenery.hold = true;
      st.gimmicks.push(castle(300));
      reactToLanding(st, sequenceRng(new Array(400).fill(0.5)), true, 300);
      for (let i = 0; i < 45; i++) updateGimmicks(st, sequenceRng([]), { fx: flags, view });
      expect(st.gimmicks).toHaveLength(0);
    });
  });
});

describe('night gimmicks', () => {
  const night = { fx: flags, view, night: true };
  const day = { fx: flags, view };
  /** Index into SPAWN_POOL (original entries first) as an rng draw: gulls 0, swallows 1, heron 2, turtle 15 (sail has weight 2). */
  const pick = (i: number) => (i + 0.5) / SPAWN_POOL.length;
  const spawnAt = (i: number, env: typeof night | typeof day) => {
    const st = createFxState();
    spawnGimmick(st, sequenceRng([pick(i), 0.5, 0.5, 0.5, 0.5, 0.5]), env);
    return st.gimmicks.map(g => g.type);
  };
  it('replaces gulls, swallows and heron by bats at night', () => {
    for (const i of [0, 1, 2]) expect(spawnAt(i, night)).toEqual(['bats']);
  });
  it('replaces the turtle by a hedgehog at night, on the turtle lane', () => {
    const st = createFxState();
    spawnGimmick(st, sequenceRng([pick(15), 0.5, 0.5, 0.5]), night);
    const g = st.gimmicks[0]!;
    expect(g.type).toBe('hedgehog');
    expect(g.y).toBeGreaterThanOrEqual(530); expect(g.y).toBeLessThanOrEqual(580);
    if (g.type !== 'hedgehog') throw new Error('expected a hedgehog');
    expect(g.v).toBeGreaterThanOrEqual(0.22); expect(g.v).toBeLessThanOrEqual(0.32);
  });
  it('pins the draw-to-type mapping of the current 26-slot daytime pool', () => {
    expect(SPAWN_POOL).toHaveLength(26);
    // Fixed draws, independent of SPAWN_POOL.length: adding a creature changes this mapping.
    for (const [draw, type] of [
      [0.019230769, 'gulls'], [0.057692308, 'swallows'], [0.096153846, 'heron'], [0.134615385, 'plane'],
      [0.173076923, 'ufo'], [0.211538462, 'rocket'], [0.250000000, 'satellite'], [0.288461538, 'meteor'],
      [0.326923077, 'sail'], [0.365384615, 'sail'], [0.403846154, 'row'], [0.442307692, 'cruise'],
      [0.480769231, 'fish'], [0.519230769, 'worm'], [0.557692308, 'crab'], [0.596153846, 'turtle'],
      [0.634615385, 'kite'], [0.673076923, 'dolphin'], [0.711538462, 'whale'], [0.750000000, 'castle'],
      [0.788461538, 'seal'], [0.826923077, 'clam'], [0.865384615, 'starfish'], [0.903846154, 'hermitCrab'],
      [0.942307692, 'jellyfish'], [0.980769231, 'octopus'],
    ] as const) {
      const st = createFxState();
      spawnGimmick(st, sequenceRng([draw, ...new Array(10).fill(.5)]), day);
      expect(st.gimmicks.map(g => g.type), `daytime draw ${draw}`).toEqual([type]);
    }
  });
  it('leaves other types alone at night and draws the same rng values', () => {
    expect(spawnAt(3, night)).toEqual(['plane']);
    const a = sequenceRng([pick(0), 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]), b = sequenceRng([pick(0), 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
    spawnGimmick(createFxState(), a, day, 'gulls'); spawnGimmick(createFxState(), b, night, 'gulls');
    expect(a.next()).toBe(b.next());
  });
  it('moves bats along their lane', () => {
    const st = createFxState();
    st.gimmicks.push({ type: 'bats', dir: 1, t: 0, x: 100, y: 120, v: 1.5, n: 3, done: false });
    updateGimmicks(st, sequenceRng([]), night);
    expect(st.gimmicks[0]!.x).toBeCloseTo(101.5);
  });
});


describe('seasonal gimmicks', () => {
  it('swaps the castle draw for Halloween pumpkins without extra rng draws', () => {
    const st = createFxState();
    const rng = sequenceRng([19.5 / SPAWN_POOL.length, 0.2, 0.3, 0.4, 0.5]);
    const env = { fx: flags, view, seasons: ['halloween'] as const };
    spawnGimmick(st, rng, env);
    expect(st.gimmicks.map(g => g.type)).toEqual(['pumpkins']);
    expect(rng.count).toBe(5);
  });
});


describe('seasonal spawn invariants', () => {
  const seasonal: GimmickEnv = { fx: flags, view, seasons: ['halloween'] };
  const spawn = (index: number, env: GimmickEnv) => {
    const st = createFxState();
    const rng = sequenceRng([(index + 0.5) / SPAWN_POOL.length, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
    spawnGimmick(st, rng, env);
    return { gimmicks: st.gimmicks, count: rng.count };
  };
  it('preserves every pool draw and rng consumption with absent or empty seasons', () => {
    const expected = ['gulls', 'swallows', 'heron', 'plane', 'ufo', 'rocket', 'satellite', 'meteor', 'sail', 'sail', 'row', 'cruise', 'fish', 'worm', 'crab', 'turtle', 'kite', 'dolphin', 'whale', 'castle', 'seal', 'clam', 'starfish', 'hermitCrab', 'jellyfish', 'octopus'];
    for (const night of [false, true]) for (let i = 0; i < SPAWN_POOL.length; i++) {
      const absent = spawn(i, { fx: flags, view, night });
      const empty = spawn(i, { fx: flags, view, night, seasons: [] });
      expect(empty).toEqual(absent);
      if (!night) expect(absent.gimmicks[0]!.type).toBe(expected[i]);
    }
    expect(spawn(19, seasonal).count).toBe(spawn(19, { fx: flags, view }).count);
  });
  it('swaps Halloween scenery after the night substitution', () => {
    expect(spawn(19, { ...seasonal, seasons: ['winter'] }).gimmicks[0]!.type).toBe('castle');
    expect(spawn(19, { ...seasonal, night: true }).gimmicks[0]!.type).toBe('pumpkins');
    expect(spawn(15, { ...seasonal, night: true }).gimmicks[0]!.type).toBe('hedgehog');
    expect(spawn(2, { ...seasonal, night: true }).gimmicks[0]!.type).toBe('bats');
    expect(SEASON_SWAP.halloween).toEqual({ castle: 'pumpkins', heron: 'bats' });
    expect(SEASON_SWAP.christmas).toEqual({ plane: 'santa' });
  });
  it('forced types bypass seasonal and night swaps', () => {
    for (const type of ['castle', 'pumpkins'] as const) {
      const st = createFxState();
      const rng = sequenceRng([0.2, 0.3, 0.4, 0.5]);
      spawnGimmick(st, rng, { ...seasonal, night: true }, type);
      expect(st.gimmicks[0]!.type).toBe(type);
      expect(rng.count).toBe(4);
    }
  });
  it('rejects duplicate pumpkins before consuming spawn-field rng', () => {
    const st = createFxState();
    spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), seasonal, 'pumpkins');
    const rng = sequenceRng([19.5 / SPAWN_POOL.length]);
    spawnGimmick(st, rng, seasonal);
    expect(st.gimmicks).toHaveLength(1);
    expect(rng.count).toBe(1);
  });
  it('places pumpkins in castle bands, inside the mobile view, with the same draw count', () => {
    for (const side of [0, 1]) for (const position of [0, 1]) {
      const st = createFxState();
      const rng = sequenceRng([0.2, side, position, position]);
      spawnGimmick(st, rng, seasonal, 'pumpkins');
      const g = st.gimmicks[0]!;
      expect(g.x).toBeGreaterThanOrEqual(side === 0 ? 70 : 500);
      expect(g.x).toBeLessThanOrEqual(side === 0 ? 300 : 730);
      expect(g.y).toBeGreaterThanOrEqual(560);
      expect(g.y).toBeLessThanOrEqual(590);
      expect(rng.count).toBe(4);
      const mobile = createFxState();
      spawnGimmick(mobile, sequenceRng([0.2, side, position, position]), { ...seasonal, view: { x0: 240, x1: 560, y0: 0 } }, 'pumpkins');
      expect(mobile.gimmicks[0]!.x).toBeGreaterThanOrEqual(280);
      expect(mobile.gimmicks[0]!.x).toBeLessThanOrEqual(520);
    }
  });
  it('keeps pumpkins static and passive, expires them after 50 seconds, and clears them with the toggle', () => {
    const st = createFxState();
    st.scenery.hold = true;
    spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), seasonal, 'pumpkins');
    const { x, y } = st.gimmicks[0]!;
    reactToLanding(st, sequenceRng([]), true, x);
    for (let i = 0; i < 60 * 50; i++) updateGimmicks(st, sequenceRng([]), seasonal);
    expect(st.gimmicks).toMatchObject([{ type: 'pumpkins', x, y }]);
    expect(st.particles).toHaveLength(0);
    updateGimmicks(st, sequenceRng([]), seasonal);
    expect(st.gimmicks).toHaveLength(0);
    spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), seasonal, 'pumpkins');
    updateGimmicks(st, sequenceRng([]), { ...seasonal, fx: { ...flags, gimmicks: false } });
    expect(st.gimmicks).toHaveLength(0);
  });
  it('does not read dates in fx or rendering', () => {
    for (const file of ['src/fx/gimmicks', 'src/render/gimmicks'].flatMap(d => readdirSync(d).map(f => `${d}/${f}`))) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/\bDate\b/);
    }
  });
});

// Original pool indices stay stable when new types are appended.
describe('seasonal sky vignettes', () => {
  const spawn = (index: number, env: Partial<GimmickEnv>) => {
    const st = createFxState();
    spawnGimmick(st, sequenceRng([(index + 0.5) / SPAWN_POOL.length, 0.2, 0.3, 0.4, 0.5, 0.6]), { fx: flags, view, ...env });
    return st.gimmicks[0]!;
  };
  it('selects each sky vignette only in its season', () => {
    for (const [index, season, expected] of [[5, 'newYear', 'fireworks'], [0, 'valentine', 'heartBirds'], [16, 'stPatrick', 'rainbow'], [3, 'christmas', 'santa']] as const) {
      expect(spawn(index, { seasons: [season] }).type).toBe(expected);
      expect(spawn(index, { seasons: [] }).type).not.toBe(expected);
    }
    expect(spawn(0, { seasons: ['midsummer'], night: true }).type).toBe('fireflies');
    expect(spawn(0, { seasons: ['midsummer'] }).type).toBe('gulls');
    expect(spawn(0, { seasons: ['valentine'], night: true }).type).toBe('bats');
  });
  it('falls back to the post-night base type for reduced motion', () => {
    expect(spawn(5, { seasons: ['newYear'], reducedMotion: true }).type).toBe('rocket');
    expect(spawn(0, { seasons: ['midsummer'], night: true, reducedMotion: true }).type).toBe('bats');
    expect(spawn(3, { seasons: ['christmas'], reducedMotion: true }).type).toBe('santa');
  });
});


describe('sky vignette placement and lifetime', () => {
  const skyTypes = ['fireworks', 'heartBirds', 'rainbow', 'fireflies', 'santa'] as const;
  it('forced previews bypass reduced-motion fallback and all seasonal selection', () => {
    for (const type of skyTypes) {
      const st = createFxState();
      spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), { fx: flags, view, reducedMotion: true }, type);
      expect(st.gimmicks[0]!.type).toBe(type);
    }
  });
  it('places sky anchors safely between 150 and 230, with stationary effects inside the mobile view', () => {
    for (const type of skyTypes) for (const edge of [0, 0.99999]) {
      const st = createFxState();
      spawnGimmick(st, sequenceRng([edge, edge, edge, edge]), { fx: flags, view: { x0: 240, x1: 560, y0: 0 } }, type);
      const g = st.gimmicks[0]!;
      expect(g.y).toBeGreaterThanOrEqual(150);
      expect(g.y).toBeLessThanOrEqual(230);
      if (type === 'fireworks' || type === 'rainbow' || type === 'fireflies') {
        expect(g.x).toBeGreaterThanOrEqual(300);
        expect(g.x).toBeLessThanOrEqual(500);
      }
    }
  });
  it('bounds stationary sky effects and clears every type with the gimmicks toggle', () => {
    for (const type of skyTypes) {
      const st = createFxState();
      st.scenery.hold = true;
      spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), { fx: flags, view }, type);
      const g = st.gimmicks[0]!;
      if (type === 'fireworks' || type === 'rainbow' || type === 'fireflies') {
        g.t = 60 * 20;
        updateGimmicks(st, sequenceRng([]), { fx: flags, view });
        expect(st.gimmicks).toHaveLength(0);
        spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), { fx: flags, view }, type);
      }
      updateGimmicks(st, sequenceRng([]), { fx: { ...flags, gimmicks: false }, view });
      expect(st.gimmicks).toHaveLength(0);
    }
  });
});

describe('seasonal sand swaps', () => {
  it('replaces crab, turtle and seal and reuses bats for the Halloween heron', () => {
    for (const [index, season, expected] of [[14, 'newYear', 'partyCrab'], [15, 'easter', 'bunny'], [20, 'winter', 'snowman'], [2, 'halloween', 'bats']] as const) {
      const st = createFxState();
      spawnGimmick(st, sequenceRng([(index + 0.5) / SPAWN_POOL.length, 0.2, 0.3, 0.4, 0.5, 0.6]), { fx: flags, view, seasons: [season] });
      expect(st.gimmicks[0]!.type).toBe(expected);
    }
  });
});


describe('complete festive calendar spawn bounds', () => {
  const seasons = Object.keys(SEASON_SWAP) as (keyof typeof SEASON_SWAP)[];
  const env: GimmickEnv = { fx: flags, view, seasons };
  it('uses distinct base types for overlapping events and selection consumes no extra rng', () => {
    const bases = Object.values(SEASON_SWAP).flatMap(row => Object.keys(row));
    expect(new Set(bases).size).toBe(bases.length);
    expect(bases).toHaveLength(10);
    for (const [index, night] of [[5, false], [14, false], [0, false], [16, false], [15, false], [0, true], [19, false], [2, false], [3, false], [20, false]] as const) {
      const st = createFxState(), forced = createFxState();
      const naturalRng = sequenceRng([(index + 0.5) / SPAWN_POOL.length, ...new Array(10).fill(0.4)]);
      const forcedRng = sequenceRng(new Array(10).fill(0.4));
      spawnGimmick(st, naturalRng, { ...env, night });
      spawnGimmick(forced, forcedRng, env, st.gimmicks[0]!.type);
      expect(naturalRng.count).toBe(forcedRng.count + 1);
      expect(st.gimmicks).toEqual(forced.gimmicks);
    }
  });
  it('honors night swaps before Easter and Halloween season swaps', () => {
    const st = createFxState();
    spawnGimmick(st, sequenceRng([15.5 / SPAWN_POOL.length, 0.2, 0.3, 0.4]), { ...env, night: true });
    expect(st.gimmicks[0]!.type).toBe('hedgehog');
  });
  it('keeps the cap, uniqueness and the 14–28 second cadence while the plan runs', () => {
    for (const night of [false, true]) {
      const st = createFxState();
      resetScenery(st.scenery, night ? 123 : 456);
      const rng = seededRng(7);
      const plan = [...take(sceneryDraws(night ? 123 : 456), 6)];
      expect(plan[0]!.atTick).toBe(60 * 10);
      for (let i = 1; i < plan.length; i++) {
        expect(plan[i]!.atTick - plan[i - 1]!.atTick).toBeGreaterThanOrEqual(60 * 14);
        expect(plan[i]!.atTick - plan[i - 1]!.atTick).toBeLessThanOrEqual(60 * 28);
      }
      for (let frame = 0; frame < plan[5]!.atTick + 60; frame++) {
        updateGimmicks(st, rng, { ...env, night });
        expect(st.gimmicks.length).toBeLessThanOrEqual(2);
        expect(new Set(st.gimmicks.map(g => g.type)).size).toBe(st.gimmicks.length);
      }
    }
  });
  it('keeps sand vignettes passive on landings and clears each with the toggle', () => {
    for (const type of ['partyCrab', 'bunny', 'snowman', 'pumpkins'] as const) {
      const st = createFxState();
      st.scenery.hold = true;
      spawnGimmick(st, sequenceRng([0.2, 0.3, 0.4, 0.5]), env, type);
      const g = st.gimmicks[0]!;
      reactToLanding(st, sequenceRng([]), true, g.x);
      updateGimmicks(st, sequenceRng([]), env);
      expect(st.particles).toHaveLength(0);
      expect(g.scare).toBeUndefined();
      expect(g.y).toBeGreaterThanOrEqual(530);
      expect(g.y).toBeLessThanOrEqual(590);
      if (type === 'partyCrab' || type === 'bunny') expect(g.x).toBeGreaterThan(-120);
      updateGimmicks(st, sequenceRng([]), { ...env, fx: { ...flags, gimmicks: false } });
      expect(st.gimmicks).toHaveLength(0);
    }
  });
  it('places snowmen within seal bands and the mobile view; lifetime is bounded', () => {
    for (const edge of [0, 0.99999]) {
      const st = createFxState();
      st.scenery.hold = true;
      spawnGimmick(st, sequenceRng([edge, edge, edge, edge]), { ...env, view: { x0: 240, x1: 560, y0: 0 } }, 'snowman');
      const g = st.gimmicks[0]!;
      expect(g.x).toBeGreaterThanOrEqual(275);
      expect(g.x).toBeLessThanOrEqual(525);
      expect(g.y).toBeGreaterThanOrEqual(580);
      expect(g.y).toBeLessThanOrEqual(590);
      g.t = 60 * 50;
      updateGimmicks(st, sequenceRng([]), env);
      expect(st.gimmicks).toHaveLength(0);
    }
    for (const side of [0, 0.99999]) {
      const st = createFxState();
      spawnGimmick(st, sequenceRng([0.2, side, 0.5, 0.5]), env, 'snowman');
      expect(st.gimmicks[0]!.x).toBeGreaterThanOrEqual(side === 0 ? 80 : 500);
      expect(st.gimmicks[0]!.x).toBeLessThanOrEqual(side === 0 ? 300 : 720);
    }
  });
});

function* take<T>(it: Iterator<T>, n: number): Generator<T> { for (let i = 0; i < n; i++) yield it.next().value as T; }

describe('planned scenery in updateGimmicks', () => {
  const env: GimmickEnv = { fx: flags, view };
  /** The tick at which the plan's first entry is due. */
  const firstTick = (seed: number) => sceneryDraws(seed).next().value.atTick;
  const run = (st: ReturnType<typeof createFxState>, from: number, to: number, e: GimmickEnv = env, local = false) => {
    for (let tick = from; tick <= to; tick++) updateGimmicks(st, local ? seededRng(tick) : seededRng(99), e, tick);
  };
  it('spawns the planned type at the planned tick and nothing before it', () => {
    const st = createFxState(); resetScenery(st.scenery, 279);
    const at = firstTick(279), first = sceneryPlan(279, { night: false, seasons: [] }).next().value;
    run(st, 1, at - 1);
    expect(st.gimmicks).toHaveLength(0);
    run(st, at, at);
    // a sea type without sea would be filtered; the flags here have the sea on
    expect(st.gimmicks.map(g => g.type)).toEqual([first.type]);
  });
  it('spawns once when a tick runs twice, and again never for an earlier tick (rollback)', () => {
    const st = createFxState(); resetScenery(st.scenery, 279);
    const at = firstTick(279);
    run(st, at, at); run(st, at, at); run(st, at - 5, at);
    expect(st.gimmicks).toHaveLength(1);
    expect(st.scenery.next!.index).toBe(1);   // index 0 was consumed once
  });
  it('does not depend on the local rng or on what is on screen when choosing the next type', () => {
    const a = createFxState(), b = createFxState();
    resetScenery(a.scenery, 5); resetScenery(b.scenery, 5);
    const at = firstTick(5);
    run(a, at, at, env, false);
    updateGimmicks(b, seededRng(12345), env, at);
    expect(a.gimmicks.map(g => [g.type, g.dir])).toEqual(b.gimmicks.map(g => [g.type, g.dir]));
    expect(a.scenery.next!.index).toBe(b.scenery.next!.index);
  });
  it('skips sea types without the sea effect, but the next entry still comes at its planned tick', () => {
    const st = createFxState(); resetScenery(st.scenery, 279);
    const [e0, e1] = [...take(sceneryDraws(279), 2)];
    run(st, e0!.atTick, e1!.atTick, { ...env, fx: { ...flags, sea: false } });
    expect(st.scenery.next!.index).toBe(2);
    expect(st.gimmicks.every(g => g.type !== 'sail' && g.type !== 'dolphin' && g.type !== 'whale')).toBe(true);
  });
  it('swaps fireworks for the day type under reduced motion at the same tick', () => {
    const st = createFxState();
    queueDraw(st, 'rocket');
    updateGimmicks(st, seededRng(1), { ...env, seasons: ['newYear'], reducedMotion: true }, 1);
    expect(st.gimmicks.map(g => g.type)).toEqual(['rocket']);
    const other = createFxState();
    queueDraw(other, 'rocket');
    updateGimmicks(other, seededRng(1), { ...env, seasons: ['newYear'] }, 1);
    expect(other.gimmicks.map(g => g.type)).toEqual(['fireworks']);
  });
  it('drops entries a tick jump left far behind instead of spawning them in a burst', () => {
    const st = createFxState(); resetScenery(st.scenery, 279);
    updateGimmicks(st, seededRng(1), env, 60 * 60 * 5);
    expect(st.gimmicks.length).toBeLessThanOrEqual(1);
    expect(st.scenery.next!.atTick).toBeGreaterThan(60 * 60 * 5);
  });
  it('gives both devices the same spawn parameters from the entry seed', () => {
    const a = createFxState(), b = createFxState();
    queueDraw(a, 'plane', { seed: 77 }); queueDraw(b, 'plane', { seed: 77 });
    updateGimmicks(a, seededRng(1), env, 1); updateGimmicks(b, seededRng(2), env, 1);
    expect(a.gimmicks[0]).toEqual(b.gimmicks[0]);
  });
});
