import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, type Arena } from '../../../src/config/arenas';
import type { ThemeWeekId } from '../../../src/config/sky';
import { OPEN_WEEKS } from '../../../src/data/theme-weeks';
import { createFxState } from '../../../src/fx/state';
import { drawArena } from '../../../src/render/arenas';
import { flowerX } from '../../../src/render/arenas/extras';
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
    WEEK_DECOR.weekFairy!.paint(ctx, false, 1);
    expect(at).toHaveLength(5);
    for (const [x, y] of at) { expect(Math.min(x, 1000 - x), `${x}`).toBeLessThan(130); expect(x > 834 && x < 930 && y > 380 && y < 470, `${x},${y}`).toBe(false); }
  });
  it('exists for every open week', () => { expect(OPEN_WEEKS.filter(week => !WEEK_DECOR[week])).toEqual([]); });
});

/** World x of everything the decoration paints, as [left, right] per figure, on a screen that is `width` world units wide. The court is 0 to 800. */
function figures(week: ThemeWeekId, width: number): [number, number][] {
  const stretch = width / 1000, out: [number, number][] = [], stack: DOMMatrixLike[] = [];
  let m: DOMMatrixLike = [stretch, 0, 0, 1, 400 - width / 2, 0], line = 1, depth = 0;
  const by = ([a, b, c, d, e, f]: DOMMatrixLike) => { m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; };
  const see = (x: number, y: number, edge = 0) => { const at = m[0] * x + m[2] * y + m[4], half = edge / 2 * Math.hypot(m[0], m[2]), box = out.at(-1)!; box[0] = Math.min(box[0], at - half); box[1] = Math.max(box[1], at + half); };
  let points: [number, number][] = [];
  /** The corners and control points of a path with absolute commands: no curve reaches past them. */
  const pathPoints = (p?: { d: string }): [number, number][] => {
    if (!p) return points;
    const found: [number, number][] = [];
    let x = 0, y = 0;
    for (const [, command, list] of p.d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
      const n = (list!.match(/-?[\d.]+/g) ?? []).map(Number);
      expect('MLHVCSQTZ', p.d).toContain(command);
      for (let i = 0; i < n.length; i += command === 'H' || command === 'V' ? 1 : 2) {
        if (command === 'H') x = n[i]!; else if (command === 'V') y = n[i]!; else [x, y] = [n[i]!, n[i + 1]!];
        found.push([x, y]);
      }
    }
    return found;
  };
  vi.stubGlobal('Path2D', class { constructor(readonly d: string) {} });
  const { ctx } = recordingCanvas({ onSet: (prop, value) => { if (prop === 'lineWidth') line = value as number; }, handlers: {
    save() { stack.push(m); if (depth++ === 0) out.push([Infinity, -Infinity]); }, restore() { m = stack.pop()!; depth--; },
    translate(x: number, y: number) { by([1, 0, 0, 1, x, y]); }, scale(x: number, y: number) { by([x, 0, 0, y, 0, 0]); }, rotate(a: number) { by([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    createLinearGradient() { return { addColorStop() {} }; }, beginPath() { points = []; },
    moveTo(x: number, y: number) { points.push([x, y]); }, lineTo(x: number, y: number) { points.push([x, y]); },
    roundRect(x: number, y: number, w: number, h: number) { points.push([x, y], [x + w, y], [x, y + h], [x + w, y + h]); },
    ellipse(x: number, y: number, rx: number, ry: number) { points.push([x - rx, y], [x + rx, y], [x, y - ry], [x, y + ry]); },
    fill(p?: { d: string }) { for (const [x, y] of pathPoints(p)) see(x, y); }, stroke(p?: { d: string }) { for (const [x, y] of pathPoints(p)) see(x, y, line); },
  } });
  WEEK_DECOR[week]!.paint(ctx, false, stretch);
  return out;
}
type DOMMatrixLike = [number, number, number, number, number, number];

describe('the comet flag and the telescope of Space Week in Moon Base', () => {
  /** From an upright phone (800 units: the court fills the screen) to more than twice the court. A pole is 4 units to each side of x = 0 and x = 800. */
  const widths = Array.from({ length: 1101 }, (_, i) => 800 + i);
  const poles = (width: number) => width > 800;
  it('keeps the telescope clear of the flag pole, the dish and the dome at every screen width, inside the screen', () => {
    let shown = 0;
    for (const width of widths) {
      const [, telescope] = figures('weekSpace', width), art = (x: number) => (x - 500) * width / 1000 + 400;
      if (!telescope) continue;
      shown++;
      if (poles(width)) expect(telescope[0] - 804, `pole at ${width}`).toBeGreaterThan(7);
      expect(telescope[0] - art(933), `foot of the dish at ${width}`).toBeGreaterThan(0);
      expect(telescope[0] - art(893), `dome at ${width}`).toBeGreaterThan(20);
      expect(400 + width / 2 - telescope[1], `screen edge at ${width}`).toBeGreaterThan(4);
    }
    expect(shown).toBeGreaterThan(900);
  });
  it('shows the telescope on upright screens and from 1.55:1, and only the flag where the pole leaves no room', () => {
    for (const [width, count] of [[800, 2], [801, 1], [863, 1], [900, 1], [930, 2], [960, 2], [1067, 2], [1298, 2], [1400, 2]] as const) expect(figures('weekSpace', width), `${width}`).toHaveLength(count);
  });
  it('keeps the flag clear of the pole and the glass flower at every screen width', () => {
    for (const width of widths) {
      const [flag] = figures('weekSpace', width), stretch = width / 1000, edge = 400 - width / 2, bell = flowerX(stretch) * stretch + edge + 29;
      expect(flag![0] - bell, `flower at ${width}`).toBeGreaterThan(0);
      if (poles(width)) expect(Math.max(flag![0] - 4, -4 - flag![1]), `pole at ${width}`).toBeGreaterThan(5);
      expect(flag![1], `outer part at ${width}`).toBeLessThan(150);
    }
  });
});

describe.each([
  // The fixed objects of the arena at the height of the figures, in art units: what stands left of the first number and right of the second.
  { week: 'weekOcean', count: 2, fixed: [216, 917] },
  // The Stadium has no fixed object there: only the screen edge counts.
  { week: 'weekChampions', count: 2, fixed: [-20, 1020] },
  { week: 'weekHeroes', count: 2, fixed: [76, 929] },
  { week: 'weekTime', count: 2, fixed: [117, 922] },
] as const)('the decoration of $week', ({ week, count, fixed }) => {
  const widths = Array.from({ length: 1101 }, (_, i) => 800 + i);
  it('shows every figure and keeps it 8 units from the poles and the fixed objects, inside the screen and far from the net, at every screen width', () => {
    for (const width of widths) {
      const all = figures(week, width), art = (x: number) => (x - 500) * width / 1000 + 400;
      expect(all, `${width}`).toHaveLength(count);
      for (const [left, right] of all) {
        const at = `${left.toFixed(1)} to ${right.toFixed(1)} at ${width}`;
        if (width > 801) for (const pole of [0, 800]) expect(Math.max(left - pole - 4, pole - 4 - right), `pole ${pole}, ${at}`).toBeGreaterThan(7.5);
        expect(Math.min(left - art(fixed[0]), art(fixed[1]) - right), `fixed object, ${at}`).toBeGreaterThan(7.5);
        expect(Math.min(left - art(0), art(1000) - right), `screen edge, ${at}`).toBeGreaterThan(4);
        expect(Math.max(left - 400, 400 - right), `net, ${at}`).toBeGreaterThan(225);
      }
    }
  });
});
