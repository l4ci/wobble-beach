import { expect, type Page } from '@playwright/test';

/** Poll from the runner: page timers stay frozen until capture advances __tick. */
export async function waitForPageState(page: Page, predicate: () => boolean, timeout: number): Promise<void> {
  await expect.poll(() => page.evaluate(predicate), { intervals: [50], timeout }).toBe(true);
}

/** App capture readiness (the debug hook is mounted before async boot finishes). */
export async function waitForBuildBoot(page: Page, timeout: number): Promise<void> {
  await waitForPageState(page, () => !!window.__wbDebug, timeout);
  await waitForPageState(page, () => (window as unknown as { __clock: { rafQueued: number } }).__clock.rafQueued > 0, timeout);
  // A viewport RAF can precede boot. The start screen and game loop publish in the same task.
  await waitForPageState(page, () => !!document.querySelector('#m-step1:not([hidden]), #m-onboard:not([hidden])'), timeout);
}
