import { afterEach, describe, expect, it, vi } from 'vitest';
import { advanceClock, startLoop } from '../../../src/game/loop';

/** Runs `advanceClock` over display timestamps; returns ticks per frame and alpha per frame. */
function run(frameMs: number, dt: number, frames: number) {
  let acc = 0; const ticks: number[] = [], alpha: number[] = [];
  for (let i = 0; i < frames; i++) { const r = advanceClock(acc, frameMs, dt); acc = r.acc; ticks.push(r.ticks); alpha.push(r.alpha); }
  return { ticks, alpha };
}
const DT = 1000 / 60;

it('60 Hz display, normal speed: one tick per frame, alpha stays on the sub-tick remainder', () => {
  const { ticks, alpha } = run(1000 / 60 + 0.5, DT, 6);
  expect(ticks.slice(0, 2)).toEqual([1, 1]);
  expect(alpha[0]).toBeCloseTo(0.03, 2);
  expect(alpha[1]).toBeCloseTo(0.06, 2);
  for (const a of alpha) { expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(1); }
});

it('120 Hz display: every second frame runs a tick and alpha ramps 0.5 -> 0 -> 0.5', () => {
  const { ticks, alpha } = run(1000 / 120, DT, 6);
  expect(ticks).toEqual([0, 1, 0, 1, 0, 1]);
  expect(alpha[0]).toBeCloseTo(0.5, 5);
  expect(alpha[1]).toBeCloseTo(0, 5);
  expect(alpha[2]).toBeCloseTo(0.5, 5);
});

it('60 Hz display with Turbo (1.25x): ticks-per-frame is 1 or 2 and alpha is the exact remainder', () => {
  const dt = DT / 1.25;
  const { ticks, alpha } = run(1000 / 60, dt, 8);
  const total = ticks.reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThanOrEqual(9); expect(total).toBeLessThanOrEqual(10);   // 8 frames * 1.25 ticks, boundary float-safe
  expect(ticks.filter(t => t === 2).length).toBeGreaterThanOrEqual(1);
  expect(ticks.every(t => t === 1 || t === 2)).toBe(true);
  for (const a of alpha) { expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(1); }
  expect(alpha[0]).toBeCloseTo(0.25, 5);
});

it('clamps a long stall to 100 ms of simulation', () => {
  const r = advanceClock(0, 5000, DT);
  expect(r.ticks).toBeGreaterThanOrEqual(5); expect(r.ticks).toBeLessThanOrEqual(6);
  expect(r.alpha).toBeGreaterThanOrEqual(0);
  expect(r.alpha).toBeLessThan(1);
});

it('3152 a frame never runs more than 20 ticks and carries no backlog into the next one', () => {
  const r = advanceClock(0, 100, 0.001);
  expect(r).toEqual({ ticks: 20, acc: 0, alpha: 0 });
  expect(advanceClock(0, 100, DT / 1.5 / 1.1).ticks).toBeLessThan(20);   // the fastest match, watched while it catches up
});

it('startLoop hands draw the alpha, or exactly 1 when interpolate() is false (frozen test clock)', () => {
  const run = (interpolate: boolean) => {
    const frames: ((t: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { frames.push(cb); return 1; });
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const alphas: number[] = [];
    startLoop(() => {}, a => alphas.push(a), () => 1, () => {}, () => interpolate);
    frames.shift()!(1000 / 120);   // 120 Hz frame: no tick yet, alpha 0.5
    return alphas[0];
  };
  expect(run(true)).toBeCloseTo(0.5, 5);
  expect(run(false)).toBe(1);
});
/** Runs the loop for `seconds` at a display rate (with optional jitter in ms) and reports draws and ticks. */
function simulate(hz: number, seconds: number, opts: { cap: boolean; resting?: boolean; interpolate?: boolean; jitter?: (i: number) => number }): { draws: number; ticks: number; calls: number; after: number; afterPainted: number } {
  const frames: ((t: number) => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { frames.push(cb); return 1; });
  vi.spyOn(performance, 'now').mockReturnValue(0);
  let draws = 0, ticks = 0, calls = 0, after = 0, afterPainted = 0;
  startLoop(() => { ticks++; }, (_a, paint) => { calls++; if (paint) draws++; }, () => 1, f => { after++; if (f.painted) afterPainted++; }, () => opts.interpolate ?? true, () => opts.resting ? 'resting' : opts.cap ? 'menu' : 'display');
  const n = Math.round(hz * seconds);
  for (let i = 1; i <= n; i++) frames.shift()!(i * 1000 / hz + (opts.jitter?.(i) ?? 0));
  return { draws, ticks, calls, after, afterPainted };
}

describe('menu draw cap', () => {
  it('draws about 60 times a second on a 120 Hz display in the menu, ticks unchanged', () => {
    const r = simulate(120, 10, { cap: true });
    expect(r.draws).toBeGreaterThanOrEqual(595); expect(r.draws).toBeLessThanOrEqual(605);
    expect(r.ticks).toBeGreaterThanOrEqual(595); expect(r.ticks).toBeLessThanOrEqual(600);
  });
  it('skips only the painting: draw work and afterFrame still run on every frame (nothing waits on a starved hook)', () => {
    const r = simulate(120, 10, { cap: true });
    expect(r.calls).toBe(1200);
    expect(r.after).toBe(1200);
    expect(r.afterPainted).toBe(r.draws);
    expect(r.draws).toBeLessThan(700);
  });
  it('draws on every frame at 120 Hz in a match', () => {
    const r = simulate(120, 10, { cap: false });
    expect(r.draws).toBe(1200);
    expect(r.ticks).toBeGreaterThanOrEqual(595);
  });
  it('skips nothing at 60 Hz in the menu, even with jitter', () => {
    expect(simulate(60, 10, { cap: true }).draws).toBe(600);
    expect(simulate(60, 10, { cap: true, jitter: i => (i % 2 ? -2 : 2) }).draws).toBe(600);
  });
  it('draws once per frame on the frozen test clock even in the menu', () => {
    const r = simulate(120, 5, { cap: true, interpolate: false });
    expect(r.draws).toBe(600);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('resting scene draw rate', () => {
  it.each([60, 120, 144, 240])('paints at 30 Hz on a %i Hz display and keeps fixed ticks and frame hooks', hz => {
    const r = simulate(hz, 10, { cap: false, resting: true });
    expect(r.draws).toBeGreaterThanOrEqual(299);
    expect(r.draws).toBeLessThanOrEqual(301);
    expect(r.ticks).toBeGreaterThanOrEqual(599);
    expect(r.ticks).toBeLessThanOrEqual(600);
    expect(r.calls).toBe(hz * 10);
    expect(r.after).toBe(hz * 10);
    expect(r.afterPainted).toBe(r.draws);
  });
  it('paints every frozen frame even at the resting rate', () => {
    expect(simulate(60, 5, { cap: false, resting: true, interpolate: false }).draws).toBe(300);
  });
  it('paints state changes immediately without resetting the tick accumulator', () => {
    const frames: ((t: number) => void)[] = [], painted: [number, boolean][] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { frames.push(cb); return 1; });
    vi.spyOn(performance, 'now').mockReturnValue(0);
    let cadence: 'resting' | 'display' = 'resting', ticks = 0;
    startLoop(() => { ticks++; }, (alpha, paint) => painted.push([alpha, paint]), () => 1, () => {}, () => true, () => cadence);
    frames.shift()!(20);
    frames.shift()!(25);
    cadence = 'display'; frames.shift()!(30); // resume between two ticks: draw the current interpolation immediately
    cadence = 'resting'; frames.shift()!(35); // pausing again also gets its first frame immediately
    expect(painted.map(([, paint]) => paint)).toEqual([true, false, true, true]);
    expect(painted[2][0]).toBeCloseTo(0.8);
    expect(ticks).toBe(2);
  });
});
