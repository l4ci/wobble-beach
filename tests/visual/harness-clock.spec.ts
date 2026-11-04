import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { waitForBuildBoot, waitForPageState } from './wait-for-state';

type ProbeWindow = Window & { __probes: number; __clock: { t: number; rafQueued: number } };

for (const readiness of ['debug hook', 'queued animation frame'] as const) {
  test(`capture observes a late ${readiness} with its clock frozen @desktop`, async ({ page }) => {
    await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
    await page.goto('data:text/html,<html><body>capture clock</body></html>');
    await page.evaluate(() => { (window as unknown as ProbeWindow).__probes = 0; });

    const predicate = readiness === 'debug hook'
      ? () => { (window as unknown as ProbeWindow).__probes++; return !!window.__wbDebug; }
      : () => { (window as unknown as ProbeWindow).__probes++; return (window as unknown as ProbeWindow).__clock.rafQueued > 0; };
    // Catch immediately so a regression cannot leave an unhandled rejection while
    // the test publishes readiness. Neither predicate may advance the page clock.
    const waiting = waitForPageState(page, predicate, 2_000).then(() => null, (error: unknown) => error);
    await expect.poll(() => page.evaluate(() => (window as unknown as ProbeWindow).__probes)).toBeGreaterThan(0);
    if (readiness === 'debug hook') {
      await page.evaluate(() => { (window as unknown as { __wbDebug: object }).__wbDebug = {}; });
    } else {
      await page.evaluate(() => { requestAnimationFrame(() => {}); });
    }
    expect(await waiting).toBeNull();
    expect(await page.evaluate(() => (window as unknown as ProbeWindow).__probes)).toBeGreaterThan(1);
    expect(await page.evaluate(() => (window as unknown as ProbeWindow).__clock.t)).toBe(0);
  });
}

test('capture waits for the start screen when only a viewport frame is queued @desktop', async ({ page }) => {
  await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
  await page.goto('data:text/html,<div id="m-step1" hidden></div><div id="m-onboard" hidden></div>');
  await page.evaluate(() => {
    const probe = window as unknown as ProbeWindow;
    probe.__probes = 0;
    Object.assign(window, { __wbDebug: {} });
    requestAnimationFrame(() => {});
    Object.defineProperty(probe.__clock, 'rafQueued', { configurable: true, get() { probe.__probes++; return 1; } });
  });
  let ready = false;
  const waiting = waitForBuildBoot(page, 2_000).then(() => { ready = true; return null; }, (error: unknown) => error);
  await expect.poll(() => page.evaluate(() => (window as unknown as ProbeWindow).__probes)).toBeGreaterThan(0);
  await page.evaluate(() => null); // flush the observed readiness result back to the runner
  expect(ready).toBe(false);
  await page.evaluate(() => { document.getElementById('m-step1')!.hidden = false; });
  expect(await waiting).toBeNull();
  expect(await page.evaluate(() => (window as unknown as ProbeWindow).__clock.t)).toBe(0);
});
