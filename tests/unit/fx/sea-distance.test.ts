import { describe, expect, it, vi } from 'vitest';
import * as sfx from '../../../src/audio/sfx';
import type { Arena } from '../../../src/config/arenas';
import { arenaAllows, hasSea } from '../../../src/config/arena-visitors';
import { ARENAS } from '../../../src/config/arenas';
import { spawnGimmick, updateGimmicks, type Gimmick, type GimmickEnv, type GimmickType } from '../../../src/fx/gimmicks';
import { GIMMICKS } from '../../../src/fx/gimmicks/table';
import { sceneFx } from '../../../src/fx/scene-fx';
import { sceneHits } from '../../../src/fx/scene';
import { createFxState } from '../../../src/fx/state';
import { drawSeaGimmicks } from '../../../src/render/gimmicks';
import { seededRng } from '../../../src/sim/rng';
import { recordingCanvas } from './recording-canvas';
import { queueDraw } from './scenery-helpers';

const fx = { gimmicks: true, sea: true, particles: true };
const view = { x0: 0, x1: 800, y0: 0 };
const SEA = (Object.keys(GIMMICKS) as GimmickType[]).filter(t => GIMMICKS[t].layer === 'sea');
/** The water each arena paints between its horizon line and the sand or the rail, read off `render/arenas/illustration.ts`. */
const WATER: Partial<Record<Arena, readonly [horizon: number, shore: number]>> = { beach: [398, 463], cove: [393, 465], jungle: [424, 465], lake: [381, 449] };
const seaArenas = ARENAS.filter(a => hasSea(a));

/** One planned visit, as the match shows it one tick after it entered. */
function visit(type: GimmickType, seed: number, arena: Arena = 'beach'): Gimmick {
  const st = createFxState();
  queueDraw(st, type, { seed });
  updateGimmicks(st, seededRng(1), { arena, shown: arena, fx, view } as GimmickEnv, 1);
  expect(st.gimmicks.map(g => g.type)).toEqual([type]);
  return st.gimmicks[0]!;
}
/** How large the renderer paints a gimmick: the product of the uniform scales it sets (mirroring aside). */
function paintedSize(g: Gimmick): number {
  const { ctx, methods } = recordingCanvas({ keepState: false });
  drawSeaGimmicks(ctx, [{ ...g, t: 100 }], true); drawSeaGimmicks(ctx, [{ ...g, t: 100 }], false);
  const first = methods.find(c => c.op === 'scale');
  return first ? Math.abs(first.args[1] as number) : 1;
}
/** One visit per distance, far to near. */
function distances(type: GimmickType, arena: Arena = 'beach'): Gimmick[] {
  const byY = new Map<number, Gimmick>();
  for (let seed = 1; seed <= 60; seed++) { const g = visit(type, seed, arena); byY.set(Math.round(g.y * 10), g); }
  return [...byY.values()].sort((a, b) => a.y - b.y);
}

describe('distance of sea gimmicks', () => {
  it.each(SEA)('%s comes at three or more distances, and a nearer one is larger and lower on the water', type => {
    const seen = distances(type);
    expect(seen.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]!.y - seen[i - 1]!.y).toBeGreaterThanOrEqual(8);
      expect(paintedSize(seen[i]!) / paintedSize(seen[i - 1]!)).toBeGreaterThanOrEqual(1.25);
    }
  });

  it('paints the nearest cruise ship at twice the size of v0.32.0 and the farthest below it', () => {
    const ships = distances('cruise').map(paintedSize);
    expect(ships.at(-1)).toBeCloseTo(2, 1);
    expect(ships[0]).toBeLessThan(0.7);
  });

  it('moves a far gimmick more slowly than a near one', () => {
    for (const type of ['cruise', 'sail', 'row', 'dolphin'] as const) {
      const mean = (near: boolean) => {
        const all = Array.from({ length: 90 }, (_, i) => visit(type, i + 1)), ys = all.map(g => g.y);
        const edge = near ? Math.max(...ys) : Math.min(...ys), hits = all.filter(g => g.y === edge);
        return hits.reduce((sum, g) => sum + (g as { v: number }).v, 0) / hits.length;
      };
      expect(mean(true) / mean(false), type).toBeGreaterThan(1.4);
    }
  });

  it('derives the distance from the plan entry alone, whatever the local rng holds', () => {
    for (const type of SEA) for (const seed of [3, 4, 5, 6]) {
      const a = createFxState(), b = createFxState();
      queueDraw(a, type, { seed }); queueDraw(b, type, { seed });
      const env = { arena: 'beach', shown: 'beach', fx, view } as GimmickEnv;
      updateGimmicks(a, seededRng(1), env, 1); updateGimmicks(b, seededRng(777), env, 1);
      expect(a.gimmicks).toEqual(b.gimmicks);
      expect(a.gimmicks[0]).toHaveProperty('depth');
    }
  });

  it('keeps the waterline of every kind inside the water of every arena that shows it', () => {
    /** Painted reach below the waterline (hull, wake, oar, tentacles) at size 1, from the arena artwork. */
    const reach: Record<string, number> = { cruise: 15, sail: 15, row: 15, whale: 8, dolphin: 0, fish: 0, jellyfish: 12, octopus: 4 };
    for (const arena of seaArenas) for (const type of SEA.filter(t => arenaAllows(arena, t))) {
      const [horizon, shore] = WATER[arena]!;
      for (const g of distances(type, arena)) {
        expect(g.y, `${arena} ${type} below the horizon`).toBeGreaterThan(horizon + 2);
        expect(g.y + reach[type]! * paintedSize(g), `${arena} ${type} above the shore`).toBeLessThanOrEqual(shore);
      }
    }
  });

  it('follows the water on screen: a gimmick of the home beach stays in the sea of the next scene', () => {
    const st = createFxState(); st.scenery.hold = true;
    spawnGimmick(st, seededRng(4), { arena: 'beach', fx, view }, 'fish');
    for (const shown of ['beach', 'lake', undefined] as const) {
      updateGimmicks(st, seededRng(1), { arena: 'lake', shown, fx, view } as GimmickEnv);
      const [top, bottom] = shown ? WATER[shown]! : [440, 465];
      expect(st.gimmicks[0]!.y).toBeGreaterThan(top); expect(st.gimmicks[0]!.y).toBeLessThanOrEqual(bottom);
    }
  });

  it('keeps standing visitors of the cove out of the rocks on both sides while they are behind them', () => {
    for (const type of ['fish', 'jellyfish', 'octopus'] as const) for (let seed = 1; seed < 80; seed++) {
      const g = visit(type, seed, 'cove');
      if (g.y >= 424) continue;
      expect(g.x).toBeGreaterThan(800 * .31); expect(g.x).toBeLessThan(800 * .69);
    }
  });

  it('leaves sky and sand gimmicks without a distance', () => {
    for (const type of ['plane', 'kite', 'seal', 'turtle'] as const) expect(visit(type, 3)).not.toHaveProperty('depth');
  });
});

describe('reactions at a distance', () => {
  const env = { fx: { ...fx, clouds: false, sun: false, shadows: false, fps: false, screenShake: true }, viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [] };
  const tap = (g: Gimmick, dx: number, dy: number) => {
    const st = createFxState(); st.gimmicks.push({ ...g });
    sceneFx(st, seededRng(1), env, g.x + dx, g.y + dy, false);
    return st;
  };
  it('lets the tap area of the cruise ship grow and shrink with the painted ship', () => {
    const horn = vi.spyOn(sfx, 'shipHorn').mockImplementation(() => {});
    const ships = distances('cruise'), far = { ...ships[0]!, x: 400 }, near = { ...ships.at(-1)!, x: 400 };
    expect(tap(near, 150, -60).gimmicks[0]).toHaveProperty('sinking');
    expect(tap(far, 80, -10).gimmicks[0]).not.toHaveProperty('sinking');
    expect(tap(far, 40, -10).gimmicks[0]).toHaveProperty('sinking');
    horn.mockRestore();
  });
  it('hits a near fish at the top of its higher jump', () => {
    const near = distances('fish').at(-1)!;
    const hits = sceneHits(near.x, near.y - 85, { sunOn: false, viewY0: 0, phase: 'menu', ball: { x: 0, y: 0 }, ballR: 0, gimmicks: [near] });
    expect(hits.effect).toMatchObject({ target: 'fish' });
  });
  it('splashes at the waterline of the gimmick, higher when it is near', () => {
    const splash = vi.spyOn(sfx, 'dolphinSplash').mockImplementation(() => {});
    const height = (g: Gimmick) => {
      const st = tap({ ...g, x: 250 }, 0, -10);
      expect(st.particles.length).toBeGreaterThan(0);
      expect(st.particles.every(p => p.y === g.y)).toBe(true);
      return Math.max(...st.particles.map(p => p.vy * p.vy));
    };
    const all = distances('dolphin');
    expect(height(all.at(-1)!) / height(all[0]!)).toBeGreaterThan(1.8);
    splash.mockRestore();
  });
});
