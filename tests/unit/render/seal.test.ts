import { describe, expect, it, vi } from 'vitest';
import { sealSnort } from '../../../src/audio/sfx';
import type { Gimmick } from '../../../src/fx/gimmicks';
import { updateGimmicks } from '../../../src/fx/gimmicks';
import { sceneFx } from '../../../src/fx/scene-fx';
import { createFxState } from '../../../src/fx/state';
import { drawSandGimmicks } from '../../../src/render/gimmicks';
import { seededRng } from '../../../src/sim/rng';

vi.mock('../../../src/audio/sfx', () => ({ sealSnort: vi.fn() }));

const seal = (t: number, dir: 1 | -1 = 1, snort = 0): Extract<Gimmick, { type: 'seal' }> =>
  ({ type: 'seal', t, dir, snort, x: 400, y: 580, done: false });
const fx = { gimmicks: true, sea: true, particles: true, clouds: false, sun: false, shadows: false, fps: false };

function paint(g: Gimmick) {
  const calls: { name: string; args: unknown[] }[] = [];
  const ctx = new Proxy({}, {
    get: (_target, name: string) => (...args: unknown[]) => calls.push({ name, args }),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  drawSandGimmicks(ctx, [g], { frame: 100 });
  return {
    z: calls.filter(c => c.name === 'fillText' && c.args[0] === 'z'),
    eye: calls.find(c => c.name === 'arc' && c.args[0] === 22)!.args,
  };
}

describe('seal sleep and departure', () => {
  it('keeps the closed eye and both z letters through the last resting tick', () => {
    for (const t of [0, 1200, 2400]) {
      const p = paint(seal(t));
      expect(p.z).toHaveLength(2);
      expect(p.eye).toEqual([22, -7, 2.2, Math.PI * 0.15, Math.PI * 0.85]);
    }
  });

  it('opens the eye and draws no z on every leaving tick in either direction', () => {
    for (const dir of [1, -1] as const) for (const t of [2401, 2500, 3000]) {
      const p = paint(seal(t, dir));
      expect(p.z).toHaveLength(0);
      expect(p.eye).toEqual([22, -7, 1.6, 0, Math.PI * 2]);
    }
  });

  it('still snorts when tapped at rest, opens its eye and returns to sleep', () => {
    const st = createFxState(), g = seal(100), rng = seededRng(1);
    st.scenery.hold = true;
    st.gimmicks.push(g);
    sceneFx(st, rng, { fx, viewY0: 0, phase: 'menu', ball: { x: 0, y: 0 }, ballR: 20, blobs: [], clouds: [] }, 408, 578, true);
    expect(g.snort).toBe(40);
    expect(sealSnort).toHaveBeenCalledTimes(1);
    expect(paint(g).z).toHaveLength(0);
    expect(paint(g).eye[2]).toBe(1.6);
    for (let i = 0; i < 40; i++) updateGimmicks(st, rng, { fx, view: { x0: 0, x1: 800, y0: 0 } });
    expect(g.snort).toBe(0);
    expect(paint(g).z).toHaveLength(2);
  });

  it('starts walking after tick 2400 at 0.6 per tick and leaves beyond the 80px margin', () => {
    for (const dir of [1, -1] as const) {
      const st = createFxState(), g = seal(2399, dir), rng = seededRng(1);
      const step = () => updateGimmicks(st, rng, { fx, view: { x0: 0, x1: 800, y0: 0 } });
      st.scenery.hold = true;
      st.gimmicks.push(g);
      step();
      expect(g.x).toBe(400);
      step();
      expect(g.x).toBeCloseTo(400 + dir * 0.6);
      expect(g.dir).toBe(dir);
      g.x = dir === 1 ? 879.4 : -79.4;
      step();
      expect(g.x).toBeCloseTo(dir === 1 ? 880 : -80);
      expect(st.gimmicks).toHaveLength(1);
      step();
      expect(st.gimmicks).toHaveLength(0);
    }
  });
});
