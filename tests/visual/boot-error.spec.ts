import { expect, test, type Page } from '@playwright/test';
import { expectBooted } from './wait-for-state';

// #2150: since #2127 the first paint loads only the chosen language table. When that chunk fails, the start error must
// still read as text with a working reload button, never as the raw key `boot.error`.
const LANG_CHUNK = /\/assets\/lang-[^/]*\.js$/;
// Playwright's WebKit requests a failed chunk only once per page: no retry, and not after a reload or a new navigation in
// the same page (a new page fetches it). Real Safari is unverified, so WebKit checks the readable error only (#2150).
const REFETCHES = (browserName: string) => browserName !== 'webkit';

/** Aborts every language chunk request; counts the requests per chunk. Set before the first visit: a cached chunk never reaches the route. */
async function blockLanguageChunks(page: Page): Promise<Map<string, number>> {
  const seen = new Map<string, number>();
  await page.route(LANG_CHUNK, route => { const url = route.request().url(); seen.set(url, (seen.get(url) ?? 0) + 1); return route.abort(); });
  return seen;
}

for (const entry of ['/dist/', '/dist/de/']) {
  test(`a failed language chunk shows a readable start error and a working reload on ${entry} @desktop`, async ({ page, browserName }) => {
    const seen = await blockLanguageChunks(page);
    await page.goto(entry);
    const box = page.locator('#boot-error[role="alert"]');
    await expect(box).toBeVisible();
    await expect(box).toContainText('Wobble Beach could not start. Please reload the page.');
    await expect(box).not.toContainText('boot.');
    // Per chunk: the start load and its one retry, then boot() asks once more. No request storm on a dead network.
    // A language entry (`/de/`) also names its chunk in a `modulepreload` link (vite.config.ts). That link is one request of
    // its own; whether an `import()` reuses its failed fetch depends on timing, so a preloaded chunk may see one request more.
    expect(seen.size, 'language chunks requested').toBeGreaterThan(0);
    const preloaded = new Set(await page.locator('link[rel="modulepreload"]').evaluateAll(links => links.map(l => (l as HTMLLinkElement).href)));
    for (const [url, count] of seen) expect(count, `requests for ${url}`).toBeLessThanOrEqual(3 + (preloaded.has(url) ? 1 : 0));
    await expect(box.getByRole('button', { name: 'Reload' })).toBeVisible();
    if (!REFETCHES(browserName)) return;
    await page.unroute(LANG_CHUNK);
    await box.getByRole('button', { name: 'Reload' }).click();
    await expectBooted(page, '#m-onboard');
    await expect(page.locator('#boot-error')).toHaveCount(0);
  });
}

test('a language chunk that fails once is retried and the game starts @desktop', async ({ page, browserName }) => {
  test.skip(!REFETCHES(browserName), 'WebKit does not refetch a failed chunk in the same page');
  const failed = new Set<string>();
  await page.route(LANG_CHUNK, route => {
    const url = route.request().url();
    if (failed.has(url)) return route.continue();
    failed.add(url);
    return route.abort();
  });
  await page.goto('/dist/');
  await expectBooted(page, '#m-onboard');
  await expect(page.locator('#boot-error')).toHaveCount(0);
  expect(failed.size, 'language chunks that failed once').toBeGreaterThan(0);
});
