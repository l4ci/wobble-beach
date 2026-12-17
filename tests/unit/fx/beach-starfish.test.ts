import { expect, it } from 'vitest';
import { GIMMICKS, SPAWN_POOL } from '../../../src/fx/gimmicks/table';
import { spawnGimmick, updateGimmicks, type GimmickType } from '../../../src/fx/gimmicks';
import { createFxState } from '../../../src/fx/state';
import { seededRng, sequenceRng } from '../../../src/sim/rng';
import { sceneFx } from '../../../src/fx/scene-fx';
import { recordingCanvas } from './recording-canvas';
import { drawSandGimmicks } from '../../../src/render/gimmicks';

const fx = { gimmicks: true, sea: true, particles: false, clouds: false, sun: false, shadows: false, fps: false, screenShake: true };
const env = { fx, view: { x0: 240, x1: 560, y0: 0 } };
const interaction = { fx, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };

it('naturally offers starfish on the sand, animates a tap slowly and settles with a new angle', () => {
  expect(GIMMICKS).toHaveProperty('starfish');
  expect(SPAWN_POOL).toContain('starfish');
  const st = createFxState(); st.scenery.hold = true;
  spawnGimmick(st, seededRng(4), env, 'starfish' as GimmickType);
  const g = st.gimmicks[0]!;
  expect(g.y).toBeGreaterThanOrEqual(550);
  const still = recordingCanvas(); drawSandGimmicks(still.ctx, [g], { frame: 0 });
  const rng = sequenceRng([]);
  sceneFx(st, rng, interaction, g.x, g.y, true);
  expect(g).toHaveProperty('turn', 1);
  for (let i = 0; i < 40; i++) updateGimmicks(st, rng, env);
  const mid = recordingCanvas(); drawSandGimmicks(mid.ctx, [g], { frame: 40 });
  expect(mid.calls.filter(([op]) => op === 'quadraticCurveTo'), 'one arm wiggles independently of the whole-body rotation')
    .not.toEqual(still.calls.filter(([op]) => op === 'quadraticCurveTo'));
  expect(mid.calls.filter(([op]) => op === 'rotate')).not.toEqual(still.calls.filter(([op]) => op === 'rotate'));
  expect(g).toHaveProperty('turn', 41);
  // Repeated taps do not restart an in-flight turn.
  sceneFx(st, rng, interaction, g.x, g.y, true);
  expect(g).toHaveProperty('turn', 41);
  for (let i = 0; i < 100; i++) updateGimmicks(st, rng, env);
  expect(g).toHaveProperty('turn', 0);
  const settled = recordingCanvas(); drawSandGimmicks(settled.ctx, [g], { frame: 140 });
  expect(settled.calls).not.toEqual(still.calls);
  updateGimmicks(st, rng, { ...env, fx: { ...fx, gimmicks: false } });
  expect(st.gimmicks).toHaveLength(0);
});
