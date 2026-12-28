import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gimmick } from '../../../src/config/gimmick-state';
import { createFxState } from '../../../src/fx/state';
import { recordingCanvas } from '../fx/recording-canvas';

const log: string[] = [];
const bottles: { spent(): boolean; spend(): void }[] = [];
vi.mock('../../../src/render/arenas/illustration', () => ({
  createIllustration: (_c: unknown, _id: unknown, _d: unknown, _fx: unknown, _w: unknown, _s: unknown, bottle: (typeof bottles)[number]) => {
    bottles.push(bottle);
    return {
      shadow: null, sun: undefined, objectShadow: () => log.push('shadow'), groundCast() {}, tap: () => null,
      paintBack: () => log.push('back'), paintHeadlands: () => log.push('headlands'), paintFront: () => log.push('front'),
    };
  },
}));
vi.mock('../../../src/render/arenas/visitors', () => ({ visitorPainter: () => (g: Gimmick) => log.push(`gimmick:${g.type}`) }));
vi.mock('../../../src/render/background', () => ({ drawCourtBounds: () => log.push('court') }));
vi.mock('../../../src/render/shells', () => ({ drawShells: () => log.push('shells') }));
vi.mock('../../../src/render/gimmicks/kite', async original => ({ ...await original<object>(), drawKiteBoats: () => log.push('kiteBoats') }));

const { drawArena } = await import('../../../src/render/arenas');

const gimmick = (type: string): Gimmick => ({ type, dir: 1, t: 0, x: 100, y: 300, done: false, v: 1 } as unknown as Gimmick);
const env = (gimmicks: Gimmick[], over: object = {}) => ({
  view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 1000, y1: 600, dpr: 1 },
  fx: { gimmicks: true, clouds: true, sun: true, sea: true, shadows: false, particles: false, fps: false, screenShake: true },
  frame: 0, sunFlash: 0, flagFlapT: [0, 0] as [number, number], clouds: [], glitter: [], gimmicks, actors: [], sandTex: {} as HTMLCanvasElement,
  rng: { next: () => 0 }, daytime: 'noon' as const, ...over,
});

beforeEach(() => { log.length = 0; bottles.length = 0; });

describe('draw order of an arena', () => {
  it('2800 leaves the flag poles and side strips out for a menu scene, and paints them on a court', () => {
    const { ctx } = recordingCanvas({ width: 1000, height: 600 }), owner = createFxState();
    drawArena(ctx, { id: 'beach', owner, identity: 1, reduced: false }, env([], { noBounds: true }));
    expect(log).not.toContain('court');
    drawArena(ctx, { id: 'beach', owner, identity: 1, reduced: false }, env([]));
    expect(log).toContain('court');
  });
  it('paints the cruise ship and the other sea and sky gimmicks after the sky and water and before the beach and foreground', () => {
    const { ctx } = recordingCanvas({ width: 1000, height: 600 });
    drawArena(ctx, { id: 'beach', owner: createFxState(), identity: 1, reduced: false }, env([gimmick('cruise'), gimmick('gulls'), gimmick('crab')]));
    expect(log.indexOf('back')).toBeLessThan(log.indexOf('gimmick:cruise'));
    expect(log.indexOf('gimmick:cruise')).toBeLessThan(log.indexOf('front'));
    expect(log.indexOf('gimmick:gulls')).toBeLessThan(log.indexOf('front'));
    expect(log).not.toContain('gimmick:crab');   // sand gimmicks stand on the beach and come with the foreground pass
  });

  it('paints a near sea gimmick over a far one, whatever entered first, and both over the sky gimmicks', () => {
    const { ctx } = recordingCanvas({ width: 1000, height: 600 });
    const near = { ...gimmick('cruise'), y: 433, depth: 1 } as Gimmick, far = { ...gimmick('sail'), y: 403, depth: 0 } as Gimmick;
    for (const order of [[near, far, gimmick('gulls')], [gimmick('gulls'), far, near]]) {
      log.length = 0;
      drawArena(ctx, { id: 'beach', owner: createFxState(), identity: 1, reduced: false }, env(order));
      expect(log.filter(l => l.startsWith('gimmick:'))).toEqual(['gimmick:gulls', 'gimmick:sail', 'gimmick:cruise']);
      expect(log.indexOf('gimmick:cruise')).toBeLessThan(log.indexOf('front'));
    }
  });

  it('paints the rocks of the cove over a gimmick behind them and under one in front of them', () => {
    const { ctx } = recordingCanvas({ width: 1000, height: 600 });
    const near = { ...gimmick('row'), y: 436, depth: 1 } as Gimmick, far = { ...gimmick('sail'), y: 398, depth: 0 } as Gimmick;
    drawArena(ctx, { id: 'cove', owner: createFxState(), identity: 1, reduced: false }, env([near, far]));
    expect(log.indexOf('gimmick:sail')).toBeLessThan(log.indexOf('headlands'));
    expect(log.indexOf('headlands')).toBeLessThan(log.indexOf('gimmick:row'));
  });

  it('paints the sand gimmicks only in the foreground pass, after the beach', () => {
    const { ctx } = recordingCanvas({ width: 1000, height: 600 });
    const result = drawArena(ctx, { id: 'beach', owner: createFxState(), identity: 1, reduced: false }, env([gimmick('crab')]));
    result.foreground();
    expect(log.indexOf('front')).toBeLessThan(log.indexOf('gimmick:crab'));
  });

  it('paints no gimmick when the setting is off', () => {
    const { ctx } = recordingCanvas({ width: 1000, height: 600 });
    const e = env([gimmick('cruise')]);
    e.fx.gimmicks = false;
    drawArena(ctx, { id: 'beach', owner: createFxState(), identity: 1, reduced: false }, e);
    expect(log.some(l => l.startsWith('gimmick:'))).toBe(false);
  });
});

describe('message bottle', () => {
  it('is spent for the match that opened it, also in a rebuilt scene, and fresh in the next match', () => {
    const owner = createFxState(), { ctx } = recordingCanvas({ width: 1000, height: 600 });
    drawArena(ctx, { id: 'beach', owner, identity: 'match-1', reduced: false }, env([]));
    expect(bottles[0]!.spent()).toBe(false);
    bottles[0]!.spend();
    // A resize or a changed setting builds a new scene for the same match.
    drawArena(ctx, { id: 'beach', owner, identity: 'match-1', reduced: false }, env([], { daytime: 'dusk' }));
    expect(bottles).toHaveLength(2);
    expect(bottles[1]!.spent()).toBe(true);
    drawArena(ctx, { id: 'beach', owner, identity: 'match-2', reduced: false }, env([]));
    expect(bottles[2]!.spent()).toBe(false);
  });
});
