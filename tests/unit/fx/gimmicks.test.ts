import { describe, expect, it } from 'vitest';
import { type Gimmick, reactToLanding, spawnGimmick, updateGimmicks } from '../../../src/fx/gimmicks';
import { createFxState } from '../../../src/fx/state';
import { sequenceRng } from '../../../src/sim/rng';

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
      st.nextGimmick = 1e9;
      st.gimmicks.push(seal(40, 2)); // t becomes 3 in this tick
      tick(st);
      expect(st.particles).toHaveLength(1);
      expect(st.particles[0]).toMatchObject({ x: 132, y: 576, vx: 1.5, vy: -1, life: 14 });
    });
    it('spawns nothing off the 3-tick beat, without snort or with particles off', () => {
      const st = createFxState();
      st.nextGimmick = 1e9;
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
      st.nextGimmick = 1e9;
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
      st.nextGimmick = 1e9;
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
  /** Index into SPAWN_POOL (21 entries) as an rng draw: gulls 0, swallows 1, heron 2, turtle 15 (sail has weight 2). */
  const pick = (i: number) => (i + 0.5) / 21;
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
  it('keeps the daytime pick identical to legacy', () => {
    expect(spawnAt(0, day)).toEqual(['gulls']);
    expect(spawnAt(1, day)).toEqual(['swallows']);
    expect(spawnAt(2, day)).toEqual(['heron']);
    expect(spawnAt(15, day)).toEqual(['turtle']);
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
