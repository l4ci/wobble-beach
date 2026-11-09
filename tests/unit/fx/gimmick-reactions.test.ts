import { describe, expect, it, vi } from 'vitest';
import * as sfx from '../../../src/audio/sfx';
import { reactToLanding, updateGimmicks, type Gimmick } from '../../../src/fx/gimmicks';
import { sceneFx } from '../../../src/fx/scene-fx';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';

describe('direct castle reaction', () => {
  it('collapses once through a scene hit and preserves landing cleanup', () => {
    const st = createFxState(), rng = seededRng(17);
    const castle: Gimmick = { type: 'castle', x: 180, y: 575, dir: 1, t: 0, done: false, fall: 0 };
    st.gimmicks.push(castle);
    st.scenery.hold = true;
    const env = {
      fx: {
        gimmicks: true,
        sea: true,
        particles: true,
        clouds: false,
        sun: false,
        shadows: false,
        fps: false
      },
      viewY0: 0,
      phase: 'menu',
      ball: { x: 700, y: 100 },
      ballR: 20,
      blobs: [],
      clouds: []
    };
    sceneFx(st, rng, env, 180, 550, true);
    expect(castle.fall).toBe(1);
    expect(st.particles).toHaveLength(14);
    sceneFx(st, rng, env, 180, 550, true);
    reactToLanding(st, rng, true, 180);
    expect(st.particles).toHaveLength(14);
    expect(castle.fall).toBe(1);
    for (let i = 0; i < 40; i++)
      updateGimmicks(st, rng, { fx: env.fx, view: { x0: 0, x1: 800, y0: 0 } });
    expect(st.gimmicks).toHaveLength(0);
  });
});

it('starts ship sinking once, stops travel and removes it after 150 ticks', () => {
  const st = createFxState(), rng = seededRng(9);
  const ship: Gimmick = { type: 'cruise', x: 200, y: 446, dir: 1, t: 10, done: false, v: .25 };
  st.gimmicks.push(ship);
  st.scenery.hold = true;
  const horn = vi.spyOn(sfx, 'shipHorn').mockImplementation(() => { }), rngBefore = rng.state();
  const env = {
    fx: {
      gimmicks: true,
      sea: true,
      particles: false,
      clouds: false,
      sun: false,
      shadows: false,
      fps: false
    },
    viewY0: 0,
    phase: 'menu',
    ball: { x: 700, y: 100 },
    ballR: 20,
    blobs: [],
    clouds: []
  };
  sceneFx(st, rng, env, 200, 420, true);
  expect(ship).toHaveProperty('sinking.elapsed', 0);
  for (let i = 0; i < 30; i++)
    updateGimmicks(st, rng, { fx: env.fx, view: { x0: 0, x1: 800, y0: 0 } });
  sceneFx(st, rng, env, 200, 420, true);
  expect(ship).toHaveProperty('sinking.elapsed', 30);
  expect(ship.x).toBe(200);
  for (let i = 30; i < 150; i++)
    updateGimmicks(st, rng, { fx: env.fx, view: { x0: -1000, x1: -200, y0: 0 } });
  expect(st.gimmicks).toHaveLength(0);
  expect(horn).toHaveBeenCalledTimes(1);
  horn.mockRestore();
  expect(rng.state()).toBe(rngBefore);
});

it('paints two clipped sinking ship pieces without changing state', async () => {
  const { drawSeaGimmicks } = await import('../../../src/render/gimmicks');
  const calls: { name: string; args: number[] }[] = [];
  const ctx = new Proxy({}, {
    get: (_target, name) => (...args: number[]) => calls.push({ name: String(name), args }),
    set: () => true
  }) as CanvasRenderingContext2D;
  const ship: Gimmick = { type: 'cruise', x: 250, y: 446, dir: 1, t: 20, done: false, v: .2, sinking: { elapsed: 60 } };
  const before = JSON.stringify(ship);
  drawSeaGimmicks(ctx, [ship], true);
  expect(calls.filter(c => c.name === 'rotate')).toHaveLength(2);
  expect(calls.filter(c => c.name === 'clip')).toHaveLength(3);
  expect(JSON.stringify(ship)).toBe(before);
});

it('cuts at the touched curve point once, keeps boat travel separate, and expires at 120 ticks', async () => {
  const { kiteGeometry, quadraticPoint } = await import('../../../src/fx/gimmick-geometry');
  for (const sea of [true, false]) {
    const st = createFxState(), rng = seededRng(9);
    const kite: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 480, y: 110, dir: 1, t: 20, done: false, v: .6, col: ['red', 'gold'] };
    st.gimmicks.push(kite);
    st.scenery.hold = true;
    const env = {
      fx: { gimmicks: true, sea, particles: false, clouds: false, sun: false, shadows: false, fps: false },
      viewY0: 0,
      viewScale: 2,
      pointerType: 'touch',
      visibleBounds: { x0: 0, x1: 800, y0: 0, y1: 600 },
      phase: 'menu',
      ball: { x: 700, y: 100 },
      ballR: 20,
      blobs: [],
      clouds: []
    };
    const geometry = kiteGeometry(kite, sea), p = quadraticPoint(geometry.string, .5);
    sceneFx(st, rng, env, p.x, p.y, false);
    expect(kite).toHaveProperty('cut.u', expect.closeTo(.5, 5));
    expect(kite).toHaveProperty('cut.point.x', expect.closeTo(p.x, 5));
    const initial = JSON.stringify(kite.cut);
    sceneFx(st, rng, env, p.x, p.y, false);
    expect(JSON.stringify(kite.cut)).toBe(initial);
    for (let i = 0; i < 30; i++)
      updateGimmicks(st, rng, { fx: env.fx, view: { x0: 0, x1: 800, y0: 0 } });
    expect(kite).toHaveProperty('cut.elapsed', 30);
    expect(kite.cut?.boat).toEqual(geometry.boat);
    expect(kite.x).toBeCloseTo(480 + 30 * .6);
    for (let i = 30; i < 120; i++)
      updateGimmicks(st, rng, { fx: env.fx, view: { x0: -1000, x1: -500, y0: 0 } });
    expect(st.gimmicks).toHaveLength(0);
    expect(st.particles).toHaveLength(0);
  }
});

it('uses CSS pointer tolerance and rejects hidden or occluded string points', async () => {
  const { kiteGeometry, quadraticPoint } = await import('../../../src/fx/gimmick-geometry');
  for (const scale of [.5, 1, 2])
    for (const pointerType of ['mouse', 'touch'])
      for (const hit of [true, false]) {
        const st = createFxState(), rng = seededRng(8);
        const kite: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 600, y: 100, dir: 1, t: 0, done: false, v: .6, col: ['red', 'gold'] };
        st.gimmicks.push(kite);
        const c = kiteGeometry(kite, true).string, p = quadraticPoint(c, .3);
        const d = pointerType === 'touch' ? 12 : 6, offset = (hit ? d - 1 : d + 1) / scale;
        const tangent = {
          x: 2 * ((1 - .3) * (c.p1.x - c.p0.x) + .3 * (c.p2.x - c.p1.x)),
          y: 2 * ((1 - .3) * (c.p1.y - c.p0.y) + .3 * (c.p2.y - c.p1.y))
        };
        const len = Math.hypot(tangent.x, tangent.y), wx = p.x + tangent.y / len * offset, wy = p.y - tangent.x / len * offset;
        const env = {
          fx: {
            gimmicks: true,
            sea: true,
            particles: false,
            clouds: false,
            sun: false,
            shadows: false,
            fps: false
          },
          viewY0: 0,
          viewScale: scale,
          pointerType,
          phase: 'menu',
          ball: { x: 700, y: 100 },
          ballR: 20,
          blobs: [],
          clouds: [],
          visibleBounds: { x0: 0, x1: 800, y0: 0, y1: 600 }
        };
        sceneFx(st, rng, env, wx, wy, false);
        expect(!!kite.cut).toBe(hit);
      }
  for (const blocker of ['bounds', 'blob', 'disabled']) {
    const st = createFxState(), rng = seededRng(8), kite: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 600, y: 100, dir: 1, t: 0, done: false, v: .6, col: ['red', 'gold'] };
    st.gimmicks.push(kite);
    const p = quadraticPoint(kiteGeometry(kite, false).string, .5);
    sceneFx(st, rng, {
      fx: {
        gimmicks: blocker !== 'disabled',
        sea: false,
        particles: false,
        clouds: false,
        sun: false,
        shadows: false,
        fps: false
      },
      viewY0: 0,
      phase: 'menu',
      ball: { x: 700, y: 100 },
      ballR: 20,
      clouds: [],
      blobs: blocker === 'blob' ? [{ x: p.x, y: p.y + 20 }] : [],
      visibleBounds: { x0: 0, x1: 800, y0: 0, y1: blocker === 'bounds' ? p.y - 20 : 600 }
    }, p.x, p.y, false);
    expect(kite.cut).toBeUndefined();
  }
});

it('draws cut halves with a gap at the saved cut and leaves the boat on the water', async () => {
  const { kiteGeometry, quadraticPoint } = await import('../../../src/fx/gimmick-geometry');
  const { drawSkyGimmicks, drawKiteBoats } = await import('../../../src/render/gimmicks');
  const st = createFxState(), rng = seededRng(9), kite: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 500, y: 100, dir: 1, t: 0, done: false, v: .6, col: ['red', 'gold'] };
  st.gimmicks.push(kite);
  st.scenery.hold = true;
  const c = kiteGeometry(kite, true).string, p = quadraticPoint(c, .5);
  const env = {
    fx: {
      gimmicks: true,
      sea: true,
      particles: false,
      clouds: false,
      sun: false,
      shadows: false,
      fps: false
    },
    viewY0: 0,
    phase: 'menu',
    ball: { x: 700, y: 100 },
    ballR: 20,
    blobs: [],
    clouds: []
  };
  sceneFx(st, rng, env, p.x, p.y, false);
  const calls: { name: string; args: number[] }[] = [];
  const ctx = new Proxy({}, {
    get: (_target, name) => (...args: number[]) => calls.push({ name: String(name), args }),
    set: () => true
  }) as CanvasRenderingContext2D;
  drawSkyGimmicks(ctx, [kite], 'black', rng, true);
  const curves = calls.filter(c => c.name === 'quadraticCurveTo');
  expect(curves).toHaveLength(2);
  expect(Math.hypot(curves[0].args[2] - p.x, curves[0].args[3] - p.y)).toBeCloseTo(3, 5);
  const lowerStart = calls.filter(c => c.name === 'moveTo')[1].args;
  expect(Math.hypot(lowerStart[0] - p.x, lowerStart[1] - p.y)).toBeCloseTo(3, 5);
  for (let i = 0; i < 30; i++)
    updateGimmicks(st, rng, { fx: env.fx, view: { x0: 0, x1: 800, y0: 0 } });
  calls.length = 0;
  const before = JSON.stringify(kite);
  drawKiteBoats(ctx, [kite], true);
  expect(calls.find(c => c.name === 'translate')?.args[0]).toBeCloseTo(310 + 18);
  expect(calls.find(c => c.name === 'translate')?.args[1]).toBeGreaterThan(445);
  expect(JSON.stringify(kite)).toBe(before);
  calls.length = 0;
  drawKiteBoats(ctx, [kite], false);
  expect(calls).toHaveLength(0);
});

it('preserves every idle kite and cruise canvas command from baseline 181658f', async () => {
  const { createHash } = await import('node:crypto');
  const { drawSkyGimmicks, drawKiteBoats, drawSeaGimmicks } = await import('../../../src/render/gimmicks');
  const calls: unknown[][] = [];
  const ctx = new Proxy({}, {
    get: (_target, name) => (...args: unknown[]) => calls.push([name, ...args]),
    set: (_target, name, value) => { calls.push([name, value]); return true; }
  }) as CanvasRenderingContext2D;
  const rng = { next: () => .5 };
  // Hashes captured from git show 181658f:src/render/gimmicks.ts; full commands include property writes and unrounded coordinates.
  for (const dir of [-1, 1])
    for (const t of [0, 17, 50])
      for (const sea of [true, false]) {
        const g: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 510, y: 110, dir, t, v: .6, col: ['#ff5a5a', '#ffd21f'], done: false };
        drawSkyGimmicks(ctx, [g], 'dark', rng, sea);
        drawKiteBoats(ctx, [g], sea);
      }
  expect(createHash('sha256').update(JSON.stringify(calls)).digest('hex')).toBe('13447d12ce70612b05858eeabac00617d4bc3cf75dbd4e92a791cecbf36caf4a');
  calls.length = 0;
  for (const dir of [-1, 1])
    for (const t of [0, 17, 50])
      for (const far of [true, false])
        drawSeaGimmicks(ctx, [{ type: 'cruise', x: 250, y: 446, dir, t, v: .2, done: false }], far);
  expect(createHash('sha256').update(JSON.stringify(calls)).digest('hex')).toBe('07562feabb9a5b66e643c1404f9155c7a799d770aa5afed85b01b6a3555c2503');
});

it('does not cut the no-sea continuation painted over by the dune and beach', async () => {
  const { kiteGeometry, quadraticPoint } = await import('../../../src/fx/gimmick-geometry');
  const st = createFxState(), rng = seededRng(1), kite: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 600, y: 100, dir: 1, t: 0, done: false, v: .6, col: ['red', 'gold'] };
  st.gimmicks.push(kite);
  const p = quadraticPoint(kiteGeometry(kite, false).string, .9);
  expect(p.y).toBeGreaterThan(440);
  sceneFx(st, rng, {
    fx: {
      gimmicks: true,
      sea: false,
      particles: false,
      clouds: false,
      sun: false,
      shadows: false,
      fps: false
    },
    viewY0: 0,
    phase: 'menu',
    ball: { x: 700, y: 100 },
    ballR: 20,
    clouds: [],
    blobs: [],
    visibleBounds: { x0: 0, x1: 800, y0: 0, y1: 600 }
  }, p.x, p.y, false);
  expect(kite.cut).toBeUndefined();
});

it('allows modest CSS padding for castles and keeps landing-before-click one-shot', () => {
  const st = createFxState(), rng = seededRng(2), castle: Extract<Gimmick, {
    type: 'castle';
  }> = { type: 'castle', x: 180, y: 575, dir: 1, t: 0, done: false, fall: 0 };
  st.gimmicks.push(castle);
  const env = {
    fx: {
      gimmicks: true,
      sea: true,
      particles: true,
      clouds: false,
      sun: false,
      shadows: false,
      fps: false
    },
    viewY0: 0,
    viewScale: 2,
    phase: 'menu',
    ball: { x: 700, y: 100 },
    ballR: 20,
    blobs: [],
    clouds: []
  };
  sceneFx(st, rng, env, 215, 550, true);
  expect(castle.fall).toBe(1);
  expect(st.particles).toHaveLength(14);
  const other: Extract<Gimmick, {
    type: 'castle';
  }> = { ...castle, x: 600, fall: 0 };
  st.gimmicks.push(other);
  reactToLanding(st, rng, true, 600);
  sceneFx(st, rng, env, 600, 550, true);
  expect(other.fall).toBe(1);
  expect(st.particles).toHaveLength(28);
});

it('retains a frozen cut across sea toggles and removes reactions when gimmicks are disabled', async () => {
  const { kiteGeometry, quadraticPoint } = await import('../../../src/fx/gimmick-geometry');
  const st = createFxState(), rng = seededRng(1), kite: Extract<Gimmick, { type: 'kite' }> = { type: 'kite', x: 600, y: 100, dir: -1, t: 0, done: false, v: .6, col: ['red', 'gold'] };
  st.gimmicks.push(kite);
  st.scenery.hold = true;
  const env = {
    fx: {
      gimmicks: true,
      sea: true,
      particles: false,
      clouds: false,
      sun: false,
      shadows: false,
      fps: false
    },
    viewY0: 0,
    phase: 'menu',
    ball: { x: 700, y: 100 },
    ballR: 20,
    clouds: [],
    blobs: []
  };
  const p = quadraticPoint(kiteGeometry(kite, true).string, .3);
  sceneFx(st, rng, env, p.x, p.y, false);
  expect(kite.cut).toBeDefined();
  const point = { ...kite.cut!.point }, curve = JSON.stringify(kite.cut!.curve);
  updateGimmicks(st, rng, { fx: { ...env.fx, sea: false }, view: { x0: 0, x1: 800, y0: 0 } });
  expect(kite.cut!.point).toEqual(point);
  expect(JSON.stringify(kite.cut!.curve)).toBe(curve);
  expect(kite.cut!.elapsed).toBe(1);
  updateGimmicks(st, rng, { fx: { ...env.fx, gimmicks: false }, view: { x0: 0, x1: 800, y0: 0 } });
  expect(st.gimmicks).toHaveLength(0);
  const ship: Extract<Gimmick, {
    type: 'cruise';
  }> = { type: 'cruise', x: 250, y: 446, dir: 1, t: 0, done: false, v: .2, sinking: { elapsed: 1 } };
  st.gimmicks.push(ship);
  updateGimmicks(st, rng, { fx: { ...env.fx, sea: false }, view: { x0: 0, x1: 800, y0: 0 } });
  expect(st.gimmicks).toHaveLength(0);
});

it('preserves an existing ship body hit ahead of an overlapping kite string', async () => {
  const { kiteGeometry, quadraticPoint } = await import('../../../src/fx/gimmick-geometry');
  const st = createFxState(), rng = seededRng(19);
  const kite: Extract<Gimmick, { type: 'kite' }> = {
    type: 'kite', x: 690, y: 100, t: 0, dir: 1, done: false, v: .6, col: ['red', 'gold'],
  };
  const ship: Extract<Gimmick, { type: 'cruise' }> = {
    type: 'cruise', x: 500, y: 446, t: 0, dir: 1, done: false, v: .2,
  };
  st.gimmicks.push(kite, ship);
  const env = {
    fx: { gimmicks: true, sea: true, particles: false, clouds: false, sun: false, shadows: false, fps: false },
    viewY0: 0, phase: 'menu', ball: { x: 700, y: 100 }, ballR: 20, blobs: [], clouds: [],
  };
  const point = quadraticPoint(kiteGeometry(kite, true).string, .95);
  sceneFx(st, rng, env, point.x, point.y, true);
  expect(ship.sinking).toEqual({ elapsed: 0 });
  expect(kite.cut).toBeUndefined();
});
