import { expect, type Page } from '@playwright/test';

/** Poll from the runner: page timers stay frozen until capture advances __tick. */
export async function waitForPageState(page: Page, predicate: () => boolean, timeout: number): Promise<void> {
  await expect.poll(() => page.evaluate(predicate), { intervals: [50], timeout }).toBe(true);
}

/**
 * Let the browser paint: wait for `frames` real rendering updates. The harness freezes the page's
 * requestAnimationFrame and timers (and its init script covers child frames), but an
 * IntersectionObserver reports in the browser's real rendering update.
 */
export async function waitForRealFrames(page: Page, frames: number): Promise<void> {
  await page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) {
      await new Promise<void>((resolve) => {
        const observer = new IntersectionObserver(() => { observer.disconnect(); resolve(); });
        observer.observe(document.documentElement);
      });
    }
  }, frames);
}

/** App capture readiness (the debug hook is mounted before async boot finishes). */
export async function waitForBuildBoot(page: Page, timeout: number): Promise<void> {
  await waitForPageState(page, () => !!window.__wbDebug, timeout);
  await waitForPageState(page, () => (window as unknown as { __clock: { rafQueued: number } }).__clock.rafQueued > 0, timeout);
  // A viewport RAF can precede boot. The start screen and game loop publish in the same task.
  await waitForPageState(page, () => !!document.querySelector('#m-step1:not([hidden]), #m-onboard:not([hidden])'), timeout);
}
