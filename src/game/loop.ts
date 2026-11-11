import { TICK_HZ } from '../config/constants';

export interface FpsInfo { fpsShown: number; frameMs: number; /** false: the frame was not painted (menu cap), so an overlay must not be drawn on top of the old picture */ painted: boolean }

/**
 * One frame of the fixed-step accumulator: `elapsed` ms (clamped to 100) are added, whole `dt` steps become ticks.
 * `alpha` (0..1) is the remainder as a fraction of a tick: the draw blends previous -> current tick by it.
 */
export function advanceClock(acc: number, elapsed: number, dt: number): { ticks: number; acc: number; alpha: number } {
  acc += Math.min(100, elapsed); let ticks = 0;
  while (acc >= dt) { acc -= dt; ticks++; }
  return { ticks, acc, alpha: acc / dt };
}

/** Menu draw cap: a frame less than this many ms after the last draw is skipped, so 120 Hz screens draw 60 times a second.
 *  12 ms sits between the 120 Hz frame (8.3 ms) and a 60 Hz frame (16.7 ms), 4.7 ms clear of the latter, so jitter never halves a 60 Hz display; 144 Hz (6.9 ms) draws every second frame (72 fps). */
export const MENU_DRAW_MIN_MS = 12;

/**
 * Fixed-step loop: `tick` runs at 60 Hz * speedFactor (accumulator, clamped to 100 ms per frame), `draw(alpha)` once per frame (alpha = share of the next tick already elapsed; 1 when `interpolate()` is false).
 * `capDraw()` true (menu phase) makes `draw(alpha, false)` run when under `MENU_DRAW_MIN_MS` passed since the last painted frame: only the painting is skipped, `draw`'s other per-frame work, `afterFrame` and the ticks still run every frame. Never skips while `interpolate()` is false (frozen test clock: one paint per tick).
 * `afterFrame` runs after the FPS bookkeeping (outside the measured frame time) with the current numbers; the caller draws the overlay there.
 */
export function startLoop(tick: () => void, draw: (alpha: number, paint: boolean) => void, speedFactor: () => number, afterFrame: (fps: FpsInfo) => void = () => {}, interpolate: () => boolean = () => true, capDraw: () => boolean = () => false): void {
  let fpsShown = 0, fpsCount = 0, fpsLast = performance.now(), frameMs = 0, frameMsAcc = 0;
  let last = performance.now(), acc = 0, lastDraw = -Infinity;
  function loop(now: number): void {
    const t0 = performance.now();
    const DT = 1000 / TICK_HZ / speedFactor();   // Turbo: Simulation läuft 25 % schneller; eigener Modus: frei
    const step = advanceClock(acc, now - last, DT); acc = step.acc; last = now;
    for (let i = 0; i < step.ticks; i++) tick();
    const live = interpolate();
    const paint = !(live && capDraw() && now - lastDraw < MENU_DRAW_MIN_MS);
    if (paint) lastDraw = now;
    draw(live ? step.alpha : 1, paint);   // interpolate() false = frozen test clock: show the newest tick
    if (paint) fpsCount++;
    frameMsAcc += performance.now() - t0;
    if (now - fpsLast >= 500) { fpsShown = Math.round(fpsCount * 1000 / (now - fpsLast)); frameMs = frameMsAcc / fpsCount; fpsCount = 0; frameMsAcc = 0; fpsLast = now; }
    afterFrame({ fpsShown, frameMs, painted: paint });   // z. B. FPS-Overlay: nach der Messung, mit den aktualisierten Werten
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
