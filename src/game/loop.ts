import { TICK_HZ } from '../config/constants';

export interface FpsInfo { fpsShown: number; frameMs: number }

/**
 * Fixed-step loop: `tick` runs at 60 Hz * speedFactor (accumulator, clamped to 100 ms per frame), `draw(alpha)` once per frame (alpha = share of the next tick already elapsed; 1 when `interpolate()` is false).
 * `afterFrame` runs after the FPS bookkeeping (outside the measured frame time) with the current numbers; the caller draws the overlay there.
 */
/**
 * One frame of the fixed-step accumulator: `elapsed` ms (clamped to 100) are added, whole `dt` steps become ticks.
 * `alpha` (0..1) is the remainder as a fraction of a tick: the draw blends previous -> current tick by it.
 */
export function advanceClock(acc: number, elapsed: number, dt: number): { ticks: number; acc: number; alpha: number } {
  acc += Math.min(100, elapsed); let ticks = 0;
  while (acc >= dt) { acc -= dt; ticks++; }
  return { ticks, acc, alpha: acc / dt };
}

export function startLoop(tick: () => void, draw: (alpha: number) => void, speedFactor: () => number, afterFrame: (fps: FpsInfo) => void = () => {}, interpolate: () => boolean = () => true): void {
  let fpsShown = 0, fpsCount = 0, fpsLast = performance.now(), frameMs = 0, frameMsAcc = 0;
  let last = performance.now(), acc = 0;
  function loop(now: number): void {
    const t0 = performance.now();
    const DT = 1000 / TICK_HZ / speedFactor();   // Turbo: Simulation läuft 25 % schneller; eigener Modus: frei
    const step = advanceClock(acc, now - last, DT); acc = step.acc; last = now;
    for (let i = 0; i < step.ticks; i++) tick();
    draw(interpolate() ? step.alpha : 1);   // interpolate() false = frozen test clock: show the newest tick
    fpsCount++; frameMsAcc += performance.now() - t0;
    if (now - fpsLast >= 500) { fpsShown = Math.round(fpsCount * 1000 / (now - fpsLast)); frameMs = frameMsAcc / fpsCount; fpsCount = 0; frameMsAcc = 0; fpsLast = now; }
    afterFrame({ fpsShown, frameMs });   // z. B. FPS-Overlay: nach der Messung, mit den aktualisierten Werten
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
