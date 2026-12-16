import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('openCase rejects an unknown case instead of accepting the catalog fallback', async ({ page }) => {
  await expect(openCase(page, 'misspelled-case')).rejects.toThrow(/case misspelled-case/);
});

test('openCase waits for all catalog cells to render and checks the selected case', async ({ page }) => {
  await openCase(page, 'foundation-buttons');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('#case-list [aria-current="page"]')).toHaveAttribute('data-case-id', 'foundation-buttons');
});

test('openCase rejects an unknown direct frame with its boot error', async ({ page }) => {
  await expect(openCase(page, 'misspelled-case', { frame: true })).rejects.toThrow(/Unknown catalog case/);
});

test('openCase waits for direct frame state actions to finish', async ({ page }) => {
  await openCase(page, 'fullscreen-offer', { frame: true, query: 'state=declined&verify=on&locale=en' });
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-fullscreen-shown', '1');
});


test('openCase rejects a different loaded case after navigation redirects', async ({ page }) => {
  await page.route('**/tools/ui-library/index.html?case=chips-basic', route => route.fulfill({
    status: 302,
    headers: { location: '/tools/ui-library/index.html?case=settings-default' },
    body: '',
  }));
  await expect(openCase(page, 'chips-basic')).rejects.toThrow(/case chips-basic/);
});

// #2167: a module request that fails while a case boots is named in the failure, so a rare gate flake shows its net error.
test('openCase names an aborted module request of the preview frame', async ({ page }) => {
  await page.route('**/src/render/background.ts', route => route.abort());
  await expect(openCase(page, 'replays-long')).rejects.toThrow(/src\/render\/background\.ts net::ERR_FAILED/);
});

test('openCase names a source module answered with an error status', async ({ page }) => {
  await page.route('**/src/render/background.ts', route => route.fulfill({ status: 500, body: '' }));
  await expect(openCase(page, 'replays-long')).rejects.toThrow(/src\/render\/background\.ts HTTP 500/);
});

test('openCase names an aborted module request of a direct frame', async ({ page }) => {
  await page.route('**/src/render/background.ts', route => route.abort());
  await expect(openCase(page, 'replays-long', { frame: true })).rejects.toThrow(/src\/render\/background\.ts net::ERR_FAILED/);
});

// #2535: a host suspend cancels every in-flight request once (net::ERR_NETWORK_IO_SUSPENDED); one reload boots the case.
test('openCase boots a direct frame after one aborted module request', async ({ page }) => {
  await page.route('**/src/render/background.ts', route => route.abort(), { times: 1 });
  await openCase(page, 'replays-long', { frame: true });
  expect(await page.evaluate(() => (Reflect.get(window, '__caseBoot') as { type: string }).type)).toBe('rendered');
  // The passing retry leaves its first error and request list in the report.
  const retries = test.info().annotations.filter(annotation => annotation.type === 'boot-retry');
  expect(retries).toHaveLength(1);
  expect(retries[0].description).toMatch(/Failed to fetch dynamically imported module[\s\S]*src\/render\/background\.ts net::ERR_FAILED/);
});

test('openCase boots the preview frame after one aborted module request', async ({ page }) => {
  await page.route('**/src/render/background.ts', route => route.abort(), { times: 1 });
  await openCase(page, 'replays-long');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
});

test('openCase does not boot again for an HTTP error beside an unrelated dropped request', async ({ page }) => {
  let fetched = 0;
  await page.route('**/src/render/background.ts', route => { fetched++; return route.fulfill({ status: 500, body: '' }); });
  // A request the boot does not need, dropped by the browser under the catalog path.
  await page.route('**/tools/ui-library/unrelated-probe.json', route => route.abort());
  await page.addInitScript(() => { void fetch('/tools/ui-library/unrelated-probe.json').catch(() => undefined); });
  await expect(openCase(page, 'replays-long', { frame: true })).rejects.toThrow(/src\/render\/background\.ts HTTP 500/);
  expect(fetched).toBe(1);
  expect(test.info().annotations.filter(annotation => annotation.type === 'boot-retry')).toEqual([]);
});

test('the dev server logs failed requests into the kept output folder', async ({ request }, testInfo) => {
  // The catalog origin refuses service routes (tools/ui-library/vite.config.ts), so this request always fails.
  const refused = `/api/log-check-${testInfo.testId}`;
  expect((await request.get(refused)).status()).toBe(403);
  const log = join(testInfo.project.outputDir, 'vite-server.log');
  await expect.poll(() => { try { return readFileSync(log, 'utf8'); } catch { return ''; } }).toContain(`403 GET ${refused}`);
});
