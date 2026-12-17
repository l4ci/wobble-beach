import { describe, expect, it, vi } from 'vitest';
import { heronCroak } from '../../../src/audio/sfx';
import { spawnGimmick, updateGimmicks } from '../../../src/fx/gimmicks';
import { sceneFx } from '../../../src/fx/scene-fx';
import { createFxState } from '../../../src/fx/state';
import { sequenceRng } from '../../../src/sim/rng';

vi.mock('../../../src/audio/sfx', () => ({ heronCroak: vi.fn() }));
const fx = { gimmicks: true, sea: true, particles: false, sun: false, clouds: false, shadows: false, fps: false, screenShake: true };
const view = { x0: 0, x1: 800, y0: 0 };

describe('heron behavior survives the artwork change', () => {
  it.each([1, -1] as const)('keeps spawning, flight and click/scare in direction %s', dir => {
    const st = createFxState(); st.scenery.hold = true;
    spawnGimmick(st, sequenceRng([dir === 1 ? 0 : 0.9, 0.5, 0.5]), { fx, view }, 'heron');
    const g = st.gimmicks[0];
    expect(g).toMatchObject({ type: 'heron', dir, x: dir === 1 ? -120 : 920, y: 170 });
    if (g.type !== 'heron') throw new Error('expected heron');
    expect(g.v).toBeCloseTo(0.95);
    g.x = 400;
    updateGimmicks(st, sequenceRng([]), { fx, view });
    expect(g.x).toBeCloseTo(400 + 0.95 * dir);
    sceneFx(st, sequenceRng([]), { fx, viewY0: 0, phase: 'idle', ball: { x: 0, y: 0 }, ballR: 10, blobs: [], clouds: [] }, g.x, g.y, false);
    expect(g.scare).toBe(60);
    expect(heronCroak).toHaveBeenCalled();
    const x = g.x, y = g.y;
    updateGimmicks(st, sequenceRng([]), { fx, view });
    expect(g.x).toBeCloseTo(x + 1.9 * dir);
    expect(g.y).toBeLessThan(y);
    expect(g.scare).toBe(59);
  });
});
