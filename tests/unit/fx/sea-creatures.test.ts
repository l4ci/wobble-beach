import { describe, expect, it, vi } from 'vitest';
import { spawnGimmick, updateGimmicks, type GimmickType } from '../../../src/fx/gimmicks';
import { GIMMICKS, SPAWN_POOL } from '../../../src/fx/gimmicks/table';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { sceneFx } from '../../../src/fx/scene-fx';
import * as sfx from '../../../src/audio/sfx';

const fx = { gimmicks: true, sea: true, particles: true, sun: false, clouds: false, shadows: false, fps: false, screenShake: true };
const env = { fx, view: { x0: 240, x1: 560, y0: 0 } };
const spawn = (type: string, night = false) => {
  expect(GIMMICKS).toHaveProperty(type);
  const st = createFxState(); st.scenery.hold = true;
  spawnGimmick(st, seededRng(9), { ...env, night }, type as GimmickType);
  return st;
};
const tick = (st: ReturnType<typeof createFxState>, count: number) => {
  for (let i = 0; i < count; i++) updateGimmicks(st, seededRng(i), env);
};

describe('jellyfish', () => {
  it('occurs naturally and keeps a night glow state with a drifting water position', () => {
    expect(SPAWN_POOL).toContain('jellyfish');
    for (const night of [false, true]) {
      const st = spawn('jellyfish', night), g = st.gimmicks[0]!;
      expect(g).toHaveProperty('night', night);
      expect(g.y).toBeGreaterThanOrEqual(448); expect(g.y).toBeLessThanOrEqual(453);
      expect(g.x).toBeGreaterThanOrEqual(275); expect(g.x).toBeLessThanOrEqual(525);
      const x = g.x; tick(st, 120);
      expect(g.x).not.toBe(x);
      expect(g).toHaveProperty('night', night);
      tick(st, 720); expect(st.gimmicks).toEqual([]);
    }
  });
  it('is cleared by the gimmick switch and sea switch', () => {
    for (const toggle of ['gimmicks', 'sea']) {
      const st = spawn('jellyfish');
      updateGimmicks(st, seededRng(1), { ...env, fx: { ...fx, [toggle]: false } });
      expect(st.gimmicks).toEqual([]);
    }
  });
});

describe('octopus', () => {
  it('occurs naturally, anchors in the visible sea and finishes its wave', () => {
    expect(SPAWN_POOL).toContain('octopus');
    const st = spawn('octopus'), g = st.gimmicks[0]!;
    expect(g.x).toBeGreaterThanOrEqual(275); expect(g.x).toBeLessThanOrEqual(525);
    expect(g.y).toBeGreaterThan(440); expect(g.y).toBeLessThanOrEqual(460);   // the sea strip of the plain backdrop; the height follows the distance
    const x = g.x; tick(st, 150); expect(g.x).toBe(x);
    expect(st.gimmicks).toHaveLength(1);
    tick(st, 150); expect(st.gimmicks).toEqual([]);
  });
  it('sinks promptly with one splash after tapping the visible arm', () => {
    const st = spawn('octopus'), g = st.gimmicks[0]!;
    g.t = 100;
    const sound = vi.spyOn(sfx, 'splash').mockImplementation(() => {});
    const scene = { fx, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };
    sceneFx(st, seededRng(9), scene, g.x, g.y - 20, true);
    expect(g).toHaveProperty('sink', 0);
    expect(st.particles.length).toBeGreaterThan(0);
    const count = st.particles.length;
    sceneFx(st, seededRng(9), scene, g.x, g.y - 20, true);
    expect(st.particles).toHaveLength(count);
    expect(sound).toHaveBeenCalledTimes(1); sound.mockRestore();
    tick(st, 24); expect(st.gimmicks).toEqual([]);
  });
  it('ignores a hidden arm, and respects gimmick and sea switches', () => {
    const scene = { fx, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };
    const st = spawn('octopus'), g = st.gimmicks[0]!;
    sceneFx(st, seededRng(9), scene, g.x, g.y - 30, false);
    expect(g).not.toHaveProperty('sink');
    g.t = 100;
    sceneFx(st, seededRng(9), { ...scene, fx: { ...fx, gimmicks: false } }, g.x, g.y - 20, false);
    expect(g).not.toHaveProperty('sink');
    updateGimmicks(st, seededRng(1), { ...env, fx: { ...fx, sea: false } });
    expect(st.gimmicks).toEqual([]);
    const other = spawn('octopus');
    updateGimmicks(other, seededRng(1), { ...env, fx: { ...fx, gimmicks: false } });
    expect(other.gimmicks).toEqual([]);
  });
});
