import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, type Arena } from '../../../src/config/arenas';
import type { ThemeWeekId } from '../../../src/config/sky';
import { OPEN_WEEKS } from '../../../src/data/theme-weeks';
import { createFxState } from '../../../src/fx/state';
import { drawArena } from '../../../src/render/arenas';
import { WEEK_DECOR } from '../../../src/render/arenas/week-decor';
import type { BackgroundEnv } from '../../../src/render/background';
import { recordingCanvas } from '../fx/recording-canvas';

// #2950: the decoration of a theme week is part of the cached picture of one arena.
let surfaces = 0;
beforeEach(() => {
  surfaces = 0;
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => { surfaces++; return recordingCanvas({ width: 1000, height: 600 }).canvas; } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function match(id: Arena) {
  const owner = createFxState(), { ctx } = recordingCanvas({ width: 1000, height: 600 });
  return (week?: ThemeWeekId, gimmicks = true) => {
    const before = surfaces;
    drawArena(ctx, { id, owner, identity: 1, reduced: true, week }, {
      view: { s: 1, ox: 0, oy: 0, dpr: 1, x0: 0, x1: 1000, y0: 0, y1: 600 }, fx: { gimmicks, sea: true, sun: true, clouds: true, shadows: true }, frame: 0, sunFlash: 0,
      flagFlapT: [0, 0], clouds: [], glitter: [], gimmicks: [], actors: [], daytime: 'noon', noBounds: true, rng: { next: () => 0.5 }, sandTex: {},
    } as unknown as BackgroundEnv);
    return surfaces > before ? 'painted' : 'reused';
  };
}

describe('arena decoration of a theme week', () => {
  it('is painted once into Lantern Lake, reused on the next frames, and goes with the week', () => {
    const paint = vi.spyOn(WEEK_DECOR.weekFairy!, 'paint'), draw = match('lake');
    draw(); expect(paint).not.toHaveBeenCalled();
    expect(draw('weekFairy')).toBe('painted'); expect(paint).toHaveBeenCalledTimes(1);
    expect(draw('weekFairy')).toBe('reused'); expect(draw('weekFairy')).toBe('reused'); expect(paint).toHaveBeenCalledTimes(1);
    expect(draw()).toBe('painted'); expect(paint).toHaveBeenCalledTimes(1);
  });
  it('stays away when the extras are off, as in Purist', () => {
    const paint = vi.spyOn(WEEK_DECOR.weekFairy!, 'paint');
    match('lake')('weekFairy', false); expect(paint).not.toHaveBeenCalled();
  });
  it('leaves the other arenas as they are, with their cached picture', () => {
    const paint = vi.spyOn(WEEK_DECOR.weekFairy!, 'paint');
    for (const id of ARENAS.filter(arena => arena !== 'lake')) { const draw = match(id); draw(); expect(draw('weekFairy'), id).toBe('reused'); }
    expect(paint).not.toHaveBeenCalled();
  });
  it('draws only at the outer edges and clear of the lake dragon', () => {
    const at: [number, number][] = [], { ctx } = recordingCanvas({ handlers: { translate(x: number, y: number) { at.push([x, y]); } } });
    WEEK_DECOR.weekFairy!.paint(ctx, false);
    expect(at).toHaveLength(5);
    for (const [x, y] of at) { expect(Math.min(x, 1000 - x), `${x}`).toBeLessThan(130); expect(x > 834 && x < 930 && y > 380 && y < 470, `${x},${y}`).toBe(false); }
  });
  it('exists for every open week', () => { expect(OPEN_WEEKS.filter(week => !WEEK_DECOR[week])).toEqual([]); });
});
