import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors } from '../support/page-errors';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { PRESETS } from './presets';

declare global { interface Window { recordingFetches: boolean[] } }

/** Notes for each recording fetch whether the boot screen was gone. Once per page: a second script would count each fetch twice. */
async function watchFetches(page: Page): Promise<void> {
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.emulateMedia({ reducedMotion: 'reduce' });   // else the menu ball never rests and cannot be clicked
  await page.addInitScript(() => {
    window.recordingFetches = [];
    const original = window.fetch;
    window.fetch = (input, init) => {
      if (/(hit|smash|net|wall|sand|jump|land)-\d.*\.mp3/.test(String(input))) window.recordingFetches.push(document.getElementById('boot-loading')?.classList.contains('done') ?? true);
      return original(input, init);
    };
  });
}
async function boot(page: Page, query: string): Promise<void> {
  await page.goto(`/dist/index.html${query}`);
  await settleHome(page);
}
const fetches = (page: Page): Promise<boolean[]> => page.evaluate(() => window.recordingFetches);

test('the sound recordings load after the boot screen, and only where a test asks for them (#2877) @desktop', async ({ page }) => {
  const errors = collectPageErrors(page);
  await watchFetches(page);
  await boot(page, '');
  expect(await fetches(page)).toEqual([]);
  await boot(page, '?wbsounds=1');
  await expect.poll(async () => (await fetches(page)).length).toBe(24);
  expect(await fetches(page)).not.toContain(false);
  expect(errors).toEqual([]);
});

test('recordings that fail to load leave the menu and its logo ball working, without an error (#2877) @desktop', async ({ page }) => {
  await page.route(/-\w+\.mp3$/, route => route.fulfill({ status: 404 }));
  const failures: string[] = [];
  page.on('pageerror', e => failures.push(e.message));
  await watchFetches(page);
  await boot(page, '?wbsounds=1');
  await expect.poll(async () => (await fetches(page)).length).toBeGreaterThanOrEqual(7);
  const ball = page.locator('#m-logo-ball');
  await ball.click();
  await expect.poll(() => ball.locator('.spin').evaluate(e => (e as HTMLElement).style.transform)).toMatch(/rotate\(/);
  await page.locator('#m-inv1').click();
  await expect(page.locator('#m-inventory')).toBeVisible();
  expect(failures).toEqual([]);
});
