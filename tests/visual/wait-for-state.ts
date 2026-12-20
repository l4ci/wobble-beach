import { expect, type Page } from '@playwright/test';

/** Generous limit for the first load of a page while the machine is busy. */
export const BOOT_TIMEOUT_MS = 20_000;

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

/**
 * Setup wait for the first screen of a freshly booted page (after goto, reload or a boot helper). Not a behaviour check: while a gate runs
 * several browser suites at once, so the first load can outlast the 5 s default of `expect`. Behaviour assertions keep the default.
 * `selector` is the screen the spec starts from (`#m-step1` is the menu).
 */
export async function expectBooted(page: Pick<Page, 'locator'>, selector = '#m-step1'): Promise<void> {
  const what = selector === '#m-step1' ? 'the menu' : selector;
  await expect(page.locator(selector), `the page boots to ${what}`).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
}

/**
 * Wait until `probe` (run in the page) returns the same value in `samples` consecutive real rendering updates. Replaces a fixed sleep
 * that let layout, a ResizeObserver or a canvas resize settle: the probe reads what the test measures next, so the wait ends when it holds still.
 */
export async function waitForStable(page: Page, probe: () => unknown, what: string, samples = 4): Promise<void> {
  let last = '', same = 0;
  await expect.poll(async () => {
    await waitForRealFrames(page, 1);
    const now = JSON.stringify(await page.evaluate(probe));
    same = now === last ? same + 1 : 0;
    last = now;
    return same >= samples;
  }, { message: `${what} keeps changing`, intervals: [0], timeout: BOOT_TIMEOUT_MS }).toBe(true);
}

/** App capture readiness (the debug hook is mounted before async boot finishes). */
export async function waitForBuildBoot(page: Page, timeout: number): Promise<void> {
  await waitForPageState(page, () => !!window.__wbDebug, timeout);
  await waitForPageState(page, () => (window as unknown as { __clock: { rafQueued: number } }).__clock.rafQueued > 0, timeout);
  // A viewport RAF can precede boot. The start screen and game loop publish in the same task.
  await waitForPageState(page, () => !!document.querySelector('#m-step1:not([hidden]), #m-onboard:not([hidden])'), timeout);
}
