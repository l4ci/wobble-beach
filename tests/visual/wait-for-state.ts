import { expect, type Page } from '@playwright/test';

/** Poll from the runner: page timers stay frozen until capture advances __tick. */
export async function waitForPageState(page: Page, predicate: () => boolean, timeout: number): Promise<void> {
  await expect.poll(() => page.evaluate(predicate), { intervals: [50], timeout }).toBe(true);
}
