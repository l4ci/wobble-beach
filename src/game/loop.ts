export interface FpsInfo { fpsShown: number; frameMs: number }

/**
 * Fixed-step loop: `tick` runs at 60 Hz * speedFactor (accumulator, clamped to 100 ms per frame), `draw` once per frame.
 * `draw` gets the FPS numbers of the last 500 ms window; the caller draws the overlay if it wants one.
 */
export function startLoop(tick: () => void, draw: (fps: FpsInfo) => void, speedFactor: () => number): void {
  let fpsShown = 0, fpsCount = 0, fpsLast = performance.now(), frameMs = 0, frameMsAcc = 0;
  let last = performance.now(), acc = 0;
  function loop(now: number): void {
    const t0 = performance.now();
    const DT = 1000 / 60 / speedFactor();   // Turbo: Simulation läuft 25 % schneller; eigener Modus: frei
    acc += Math.min(100, now - last); last = now;
    while (acc >= DT) { tick(); acc -= DT; }
    draw({ fpsShown, frameMs });
    fpsCount++; frameMsAcc += performance.now() - t0;
    if (now - fpsLast >= 500) { fpsShown = Math.round(fpsCount * 1000 / (now - fpsLast)); frameMs = frameMsAcc / fpsCount; fpsCount = 0; frameMsAcc = 0; fpsLast = now; }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
