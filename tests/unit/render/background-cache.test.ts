import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawBackground, type BackgroundEnv } from '../../../src/render/background';
import { makeFakeCtx, type FakeCtx } from '../fx/recording-canvas';
import { stubDocument } from '../ui/fake-dom';

// Which layer keys invalidate which cached background layer (see the comment above BackgroundLayers).
let offscreens: FakeCtx[];
beforeEach(() => {
  offscreens = [];
  stubDocument({ createElement: () => { const o = makeFakeCtx(0, 0); offscreens.push(o); return o.canvas; } });
});
afterEach(() => vi.unstubAllGlobals());

const tex = makeFakeCtx(800, 135).canvas as unknown as HTMLCanvasElement;
const baseEnv = (): BackgroundEnv => ({
  view: { s: 1.3, ox: 4.5, oy: 12.25, x0: -3.46, y0: -9.4, x1: 618, y1: 560, dpr: 1 },
  fx: { sea: true, sun: true, clouds: true, shadows: true } as BackgroundEnv['fx'],
  frame: 0, sunFlash: 0, flagFlapT: [0, 0], clouds: [], glitter: [], gimmicks: [], actors: [], sandTex: tex,
  rng: { next: () => 0.5 } as BackgroundEnv['rng'], daytime: 'noon', noBounds: true,
});

/** Draws `n` frames of a menu scene (no shade beside the court, which has caches of its own) and returns the number of blits per layer on the last one (offscreen index 0 sky, 1 sea, 2 sand). */
function frames(f: FakeCtx, env: BackgroundEnv, n = 1): number[] {
  let last: number[] = [];
  for (let i = 0; i < n; i++) {
    f.images.length = 0;
    drawBackground(f.ctx, { ...env, frame: i });
    last = [0, 1, 2].map(k => f.images.filter(im => im.src === offscreens[k]?.canvas).length);
  }
  return last;
}

describe('background layer cache', () => {
  const warm = (f: FakeCtx, env: BackgroundEnv) => { frames(f, env, 3); };
  const ctx = () => makeFakeCtx(2600, 1600);

  it('blits sky, sea base and sand from the cache once the inputs are stable', () => {
    const f = ctx();
    expect(frames(f, baseEnv(), 1)).toStrictEqual([0, 0, 0]);
    expect(frames(f, baseEnv(), 2)).toStrictEqual([1, 1, 1]);
  });

  it('keeps animated layers live: waves and tide are drawn on every frame', () => {
    const f = ctx(); warm(f, baseEnv());
    f.calls.length = 0;
    frames(f, baseEnv());
    expect(f.calls).toContain('stroke');
    expect(f.calls).toContain('fill');
  });

  it('daytime invalidates the sky and the sea tint, not the sand', () => {
    const f = ctx(); warm(f, baseEnv());
    expect(frames(f, { ...baseEnv(), daytime: 'dusk' })).toStrictEqual([0, 0, 1]);
  });

  it('fx.sun invalidates the sky only', () => {
    const f = ctx(); warm(f, baseEnv());
    const env = baseEnv(); env.fx = { ...env.fx, sun: false };
    expect(frames(f, env)).toStrictEqual([0, 1, 1]);
  });

  it('fx.sea invalidates the sea base only', () => {
    const f = ctx(); warm(f, baseEnv());
    const env = baseEnv(); env.fx = { ...env.fx, sea: false };
    expect(frames(f, env)).toStrictEqual([1, 0, 1]);
  });

  it('a new sand texture invalidates the sand only', () => {
    const f = ctx(); warm(f, baseEnv());
    const env = baseEnv(); env.sandTex = makeFakeCtx(800, 135).canvas as unknown as HTMLCanvasElement;
    expect(frames(f, env)).toStrictEqual([1, 1, 0]);
  });

  it.each([
    ['view scale (camera zoom)', (_f: FakeCtx, e: BackgroundEnv) => { e.view = { ...e.view, s: 1.5 }; }],
    ['view offset (camera pan)', (_f: FakeCtx, e: BackgroundEnv) => { e.view = { ...e.view, ox: 5.5 }; }],
    ['device pixel ratio', (_f: FakeCtx, e: BackgroundEnv) => { e.view = { ...e.view, dpr: 1.5 }; }],
    ['canvas size (resize)', (f: FakeCtx, e: BackgroundEnv) => { f.canvas.width = 1000; e.view = { ...e.view, x1: 480 }; }],
    ['visible area only', (_f: FakeCtx, e: BackgroundEnv) => { e.view = { ...e.view, y1: 575 }; }],
  ])('%s invalidates every layer, which rebuild when stable', (_n, change) => {
    const f = ctx(); const env = baseEnv(); warm(f, env);
    change(f, env);
    expect(frames(f, env)).toStrictEqual([0, 0, 0]);
    expect(frames(f, env)).toStrictEqual([1, 1, 1]);
  });

  it('portrait: the sky layer reaches the top of the canvas above the field (view.y0 < 0)', () => {
    const f = makeFakeCtx(390, 844);
    const env = baseEnv(); env.view = { s: 0.4875, ox: 0, oy: 275.75, x0: 0, y0: -565.64, x1: 800, y1: 1165.64, dpr: 1 };
    frames(f, env, 2);
    
    expect(f.images[0]!.y).toBe(0);
  });

  it('sun flash does not invalidate the sky: the ray crown draws on top', () => {
    const f = ctx(); warm(f, baseEnv());
    f.calls.length = 0;
    expect(frames(f, { ...baseEnv(), sunFlash: 12 })).toStrictEqual([1, 1, 1]);
    expect(f.calls).toContain('rotate');
  });

  it('night keeps the twinkling stars live above a cached sky', () => {
    const f = ctx(); const env = { ...baseEnv(), daytime: 'deepnight' as const }; warm(f, env);
    f.calls.length = 0;
    expect(frames(f, env)).toStrictEqual([1, 1, 1]);
    expect(f.calls.filter(c => c === 'fillRect').length).toBeGreaterThan(30);
  });

  it('never builds a bitmap while the camera moves every frame', () => {
    const f = ctx();
    for (let i = 0; i < 8; i++) {
      const env = baseEnv(); env.view = { ...env.view, s: 1.3 + i * 0.005 };
      expect(frames(f, env)).toStrictEqual([0, 0, 0]);
    }
  });
});

it('paints foreground shells outside the static sand cache and hides them immediately with the gimmick switch', () => {
  const f = makeFakeCtx(2600, 1600), env = baseEnv();
  env.shells = (['spiral', 'urchin', 'sandDollar'] as const).map((shape, i) => ({ x: 320 + i * 50, y: 565, shape, color: '#f5dfbb', size: .7, angle: .1 }));
  env.fx = { ...env.fx, gimmicks: true };
  frames(f, env);
  expect(f.calls).toContain('ellipse');
  f.calls.length = 0;
  frames(f, { ...env, fx: { ...env.fx, gimmicks: false } });
  expect(f.calls).not.toContain('ellipse');
});
