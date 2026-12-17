import { expect, it } from 'vitest';
import { GIMMICKS, SPAWN_POOL } from '../../../src/fx/gimmicks/table';
import { spawnGimmick, updateGimmicks, type GimmickType } from '../../../src/fx/gimmicks';
import { createFxState } from '../../../src/fx/state';
import { seededRng, sequenceRng } from '../../../src/sim/rng';
import { sceneFx } from '../../../src/fx/scene-fx';
import { drawSandGimmicks } from '../../../src/render/gimmicks';
import { recordingCanvas } from './recording-canvas';

const fx = { gimmicks: true, sea: true, particles: false, clouds: false, sun: false, shadows: false, fps: false, screenShake: true };
const env = { fx, view: { x0: 240, x1: 560, y0: 0 } };
const interaction = { fx, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };

it('walks slowly within the foreground sand, hides once per tap, peeks and resumes within 50 seconds', () => {
  expect(SPAWN_POOL).toContain('hermitCrab');
  const st = createFxState(); st.scenery.hold = true;
  spawnGimmick(st, seededRng(4), env, 'hermitCrab' as GimmickType);
  const g = st.gimmicks[0]!;
  const start = g.x, rng = sequenceRng([]);
  for (let i = 0; i < 20; i++) updateGimmicks(st, rng, env);
  expect(Math.abs(g.x - start)).toBeGreaterThan(0);
  expect(Math.abs(g.x - start)).toBeLessThan(6);
  sceneFx(st, rng, interaction, g.x, g.y, true);
  expect(g).toHaveProperty('hiding', 1);
  const stopped = g.x;
  const prints = [];
  for (const ticks of [20, 80, 35]) {
    for (let i = 0; i < ticks; i++) updateGimmicks(st, rng, env);
    const canvas = recordingCanvas(); drawSandGimmicks(canvas.ctx, [g], { frame: g.t });
    prints.push(JSON.stringify(canvas.calls));
    expect(g.x).toBe(stopped);
  }
  expect(new Set(prints).size).toBe(2); // held shell, then a visible peek
  sceneFx(st, rng, interaction, g.x, g.y, true);
  expect(g).toHaveProperty('hiding', 136);
  for (let i = 0; i < 100; i++) updateGimmicks(st, rng, env);
  expect(g).toHaveProperty('hiding', 0);
  expect(g.x).not.toBe(stopped);
  for (let i = 0; i < 2600; i++) {
    updateGimmicks(st, rng, env);
    expect(g.x).toBeGreaterThanOrEqual(264); expect(g.x).toBeLessThanOrEqual(536);
    expect(g.y).toBeGreaterThanOrEqual(550); expect(g.y).toBeLessThanOrEqual(580);
  }
  g.t = 3000; updateGimmicks(st, rng, env);
  expect(st.gimmicks).toEqual([]);
});

it('ignores disabled taps and immediately hides a stale hermit fixture with the switch', () => {
  expect(GIMMICKS).toHaveProperty('hermitCrab');
  const st = createFxState(); st.scenery.hold = true;
  spawnGimmick(st, seededRng(4), env, 'hermitCrab' as GimmickType);
  const g = st.gimmicks[0]!;
  sceneFx(st, sequenceRng([]), { ...interaction, fx: { ...fx, gimmicks: false } }, g.x, g.y, true);
  expect(g).toHaveProperty('hiding', 0);
  const hidden = recordingCanvas(); drawSandGimmicks(hidden.ctx, [g], { frame: 0, enabled: false });
  expect(hidden.calls).toEqual([]);
  updateGimmicks(st, sequenceRng([]), { ...env, fx: { ...fx, gimmicks: false } });
  expect(st.gimmicks).toEqual([]);
});
