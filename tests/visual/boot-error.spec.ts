import { expect, test, type Page } from '@playwright/test';
import { expectBooted } from './wait-for-state';

// #2150: since #2127 the first paint loads only the chosen language table. When that chunk fails, the start error must
// still read as text with a working reload button, never as the raw key `boot.error`.
const LANG_CHUNK = /\/assets\/lang-[^/]*\.js$/;

/** Aborts every language chunk request and counts them. */
async function blockLanguageChunks(page: Page): Promise<{ requests: number }> {
  const seen = { requests: 0 };
  await page.route(LANG_CHUNK, route => { seen.requests++; return route.abort(); });
  return seen;
}

for (const entry of ['/dist/', '/dist/de/']) {
  test(`a failed language chunk shows a readable start error and a working reload on ${entry} @desktop`, async ({ page }) => {
    await page.goto(entry);
    await page.evaluate(() => localStorage.clear());
    const seen = await blockLanguageChunks(page);
    await page.reload();
    const box = page.locator('#boot-error[role="alert"]');
    await expect(box).toBeVisible();
    await expect(box).toContainText('Wobble Beach could not start. Please reload the page.');
    await expect(box).not.toContainText('boot.');
    // One retry per chunk, no more: the retry must not turn a dead network into a request storm.
    expect(seen.requests, 'language chunk requests').toBeLessThanOrEqual(4);
    await page.unroute(LANG_CHUNK);
    await box.getByRole('button', { name: 'Reload' }).click();
    await expectBooted(page, '#m-onboard');
    await expect(page.locator('#boot-error')).toHaveCount(0);
  });
}

test('a language chunk that fails once is retried and the game starts @desktop', async ({ page }) => {
  await page.goto('/dist/');
  await page.evaluate(() => localStorage.clear());
  const failed = new Set<string>();
  await page.route(LANG_CHUNK, route => {
    const url = route.request().url();
    if (failed.has(url)) return route.continue();
    failed.add(url);
    return route.abort();
  });
  await page.reload();
  await expectBooted(page, '#m-onboard');
  await expect(page.locator('#boot-error')).toHaveCount(0);
  expect(failed.size, 'language chunks that failed once').toBeGreaterThan(0);
});
