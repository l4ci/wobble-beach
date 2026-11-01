import { describe, expect, it } from 'vitest';
import { spawnGimmick, updateGimmicks } from '../../../src/fx/gimmicks';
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
    expect(g.v).toBeCloseTo(1.35);
  });
  it('updateGimmicks moves gimmicks by their velocity', () => {
    const st = createFxState();
    st.gimmicks.push({ type: 'plane', dir: -1, t: 0, x: 400, y: 80, v: 1.5, done: false });
    updateGimmicks(st, sequenceRng([]), { fx: flags, view, blobs: [], tickFrame: 1 });
    expect(st.gimmicks[0]!.x).toBeCloseTo(398.5);
    expect(st.gimmicks[0]!.t).toBe(1);
  });
});
