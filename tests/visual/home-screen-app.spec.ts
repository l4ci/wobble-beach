/** Home screen app (#3209): manifest, icons and the service worker without a fetch handler. */
import { expect, test } from '@playwright/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';

const BUILD = '/dist/index.html?wbdebug=1';

for (const path of [BUILD, '/dist/de/index.html?wbdebug=1']) {
  test(`the manifest and its icons load from ${path}`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.player });
    await page.goto(path);
    const found = await page.evaluate(async () => {
      const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
      const manifest = await (await fetch(href)).json() as { start_url: string; scope: string; display: string; icons: { src: string; sizes: string }[] };
      const icons = await Promise.all(manifest.icons.map(async icon => {
        const image = new Image();
        image.src = new URL(icon.src, href).href;
        await image.decode();
        return { stated: icon.sizes, real: `${image.naturalWidth}x${image.naturalHeight}` };
      }));
      return { display: manifest.display, start: new URL(manifest.start_url, href).pathname, scope: new URL(manifest.scope, href).pathname, icons };
    });
    expect(found).toMatchObject({ display: 'standalone', start: '/dist/', scope: '/dist/' });
    expect(found.icons).toHaveLength(3);
    for (const icon of found.icons) expect(icon.real).toBe(icon.stated);
  });
}

test('a test build registers no service worker unless the address asks', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player });
  await page.goto(BUILD);
  await expect(page.locator('#boot-loading')).toBeHidden({ timeout: BOOT_TIMEOUT_MS });
  // Registration waits for an idle moment; give it two before reading.
  await page.evaluate(() => new Promise<void>(done => requestIdleCallback ? requestIdleCallback(() => requestIdleCallback(() => done())) : setTimeout(done, 100)));
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

test('?wbsw=1 registers the worker, which takes over the open page and stores nothing', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player });
  await page.goto(`${BUILD}&wbsw=1`);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ''), { timeout: BOOT_TIMEOUT_MS }).toMatch(/\/dist\/sw\.js$/);
  expect(await page.evaluate(async () => (await caches.keys()).length)).toBe(0);
});
