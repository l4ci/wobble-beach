import { expect, it, vi } from 'vitest';
import { GIMMICKS, SPAWN_POOL } from '../../../src/fx/gimmicks/table';
import { spawnGimmick, updateGimmicks, type GimmickType } from '../../../src/fx/gimmicks';
import { createFxState } from '../../../src/fx/state';
import { seededRng, sequenceRng } from '../../../src/sim/rng';
import { sceneFx } from '../../../src/fx/scene-fx';
import { recordingCanvas } from './recording-canvas';
import { drawSandGimmicks } from '../../../src/render/gimmicks';
import * as sfx from '../../../src/audio/sfx';

const fx = { gimmicks: true, sea: true, particles: false, clouds: false, sun: false, shadows: false, fps: false, screenShake: true };
const view = { x0: 240, x1: 560, y0: 0 };
const env = { fx, view };
const interaction = { fx, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };

it('puts still shells in the foreground sand with two shapes and colours, without consuming the reaction rng', () => {
  const st = createFxState(), rng = seededRng(5), before = rng.state();
  st.scenery.hold = true;
  updateGimmicks(st, rng, env);
  expect(st).toHaveProperty('shells');
  const shells = st.shells!;
  expect(shells.items.filter(s => s.shape === 'fan' || s.shape === 'spiral')).toHaveLength(4);
  expect(new Set(shells.items.map(s => s.shape)).size).toBeGreaterThanOrEqual(2);
  expect(new Set(shells.items.map(s => s.color)).size).toBeGreaterThanOrEqual(2);
  for (const s of shells.items) {
    expect(s.x).toBeGreaterThanOrEqual(view.x0 + 20);
    expect(s.x).toBeLessThanOrEqual(view.x1 - 20);
    expect(s.y).toBeGreaterThanOrEqual(550);
    expect(s.y).toBeLessThanOrEqual(585);
  }
  updateGimmicks(st, rng, env);
  expect(st).toHaveProperty('shells', shells);
  expect(rng.state()).toBe(before);
});

it('opens a clam once with a sound and occasional pearl, then closes it and clears it with the switch', () => {
  expect(GIMMICKS).toHaveProperty('clam');
  expect(SPAWN_POOL).toContain('clam');
  const clack = vi.spyOn(sfx, 'crabClack').mockImplementation(() => {});
  try {
    for (const [draw, pearl] of [[0.1, true], [0.8, false]] as const) {
      const st = createFxState(); st.scenery.hold = true;
      spawnGimmick(st, seededRng(3), env, 'clam' as GimmickType);
      const g = st.gimmicks[0]!;
      expect(g.y).toBeGreaterThanOrEqual(550);
      sceneFx(st, sequenceRng([draw]), interaction, g.x, g.y, true);
      expect(g).toMatchObject({ opening: 1, pearl });
      sceneFx(st, sequenceRng([]), interaction, g.x, g.y, true);
      for (let i = 0; i < 180; i++) updateGimmicks(st, seededRng(3), env);
      expect(g).toMatchObject({ opening: 0 });
      updateGimmicks(st, seededRng(3), { ...env, fx: { ...fx, gimmicks: false } });
      expect(st.gimmicks).toHaveLength(0);
    }
    expect(clack).toHaveBeenCalledTimes(2);
  } finally { clack.mockRestore(); }
});


it('ignores clam taps when disabled and expires an idle clam without touching gameplay', () => {
  expect(GIMMICKS).toHaveProperty('clam');
  const st = createFxState(); st.scenery.hold = true;
  spawnGimmick(st, seededRng(3), env, 'clam' as GimmickType);
  const g = st.gimmicks[0]!;
  sceneFx(st, sequenceRng([]), { ...interaction, fx: { ...fx, gimmicks: false } }, g.x, g.y, true);
  expect(g).toHaveProperty('opening', 0);
  g.t = 60 * 50;
  updateGimmicks(st, sequenceRng([]), env);
  expect(st.gimmicks).toHaveLength(0);
});


it('paints distinct clam states without advancing the reaction, and hides a stale fixture immediately when disabled', () => {
  const st = createFxState();
  spawnGimmick(st, seededRng(3), env, 'clam');
  const g = st.gimmicks[0]!;
  if (g.type !== 'clam') throw new Error('expected clam');
  const prints: string[] = [];
  for (const [opening, pearl] of [[0, false], [8, false], [40, false], [40, true], [144, false]] as const) {
    g.opening = opening; g.pearl = pearl;
    const before = JSON.stringify(g), canvas = recordingCanvas();
    drawSandGimmicks(canvas.ctx, [g], { frame: 1 });
    expect(JSON.stringify(g)).toBe(before);
    prints.push(JSON.stringify(canvas.calls));
  }
  expect(new Set(prints).size).toBe(5);
  const hidden = recordingCanvas();
  drawSandGimmicks(hidden.ctx, [g], { frame: 1, enabled: false });
  expect(hidden.calls).toEqual([]);
});
