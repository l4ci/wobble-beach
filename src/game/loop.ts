import { TICK_HZ } from '../config/constants';

export interface FpsInfo { fpsShown: number; frameMs: number }

/**
 * Fixed-step loop: `tick` runs at 60 Hz * speedFactor (accumulator, clamped to 100 ms per frame), `draw` once per frame.
 * `afterFrame` runs after the FPS bookkeeping (outside the measured frame time) with the current numbers; the caller draws the overlay there.
 */
export function startLoop(tick: () => void, draw: () => void, speedFactor: () => number, afterFrame: (fps: FpsInfo) => void = () => {}): void {
  let fpsShown = 0, fpsCount = 0, fpsLast = performance.now(), frameMs = 0, frameMsAcc = 0;
  let last = performance.now(), acc = 0;
  function loop(now: number): void {
    const t0 = performance.now();
    const DT = 1000 / TICK_HZ / speedFactor();   // Turbo: Simulation läuft 25 % schneller; eigener Modus: frei
    acc += Math.min(100, now - last); last = now;
    while (acc >= DT) { tick(); acc -= DT; }
    draw();
    fpsCount++; frameMsAcc += performance.now() - t0;
    if (now - fpsLast >= 500) { fpsShown = Math.round(fpsCount * 1000 / (now - fpsLast)); frameMs = frameMsAcc / fpsCount; fpsCount = 0; frameMsAcc = 0; fpsLast = now; }
    afterFrame({ fpsShown, frameMs });   // z. B. FPS-Overlay: nach der Messung, mit den aktualisierten Werten
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
