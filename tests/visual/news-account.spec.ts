import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { NEWEST_NEWS } from '../../tools/ui-library/news-contract';

type Visit = { previousVisit?: string } | null;
const badges = ['#m-news-badge'];   // the desktop heading badge went with the panel (#1126)

async function boot(page: Page, session: () => Promise<Visit>) {
  await page.clock.setFixedTime(new Date('2026-11-19T12:00:00Z'));
  await page.addInitScript(preset => {
    if (localStorage.getItem('bv.identities')) return;
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.route('**/api/**', async route => {
    if (new URL(route.request().url()).pathname === '/api/account') {
      const visit = await session();
      return route.fulfill({ status: visit === null ? 401 : 200, json: visit === null ? {} : {
        accountId: 'news-player', isAdmin: false, email: 'news@example.com', csrfToken: 'csrf', ...visit,
      } });
    }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
}

async function expectCount(page: Page, count: number) {
  for (const selector of badges) {
    await expect(page.locator(selector)).toHaveJSProperty('hidden', count === 0);
    if (count) await expect(page.locator(selector)).toHaveText(String(count));
  }
}

test.use({ locale: 'en-US' });

test('account news waits for the session, excludes older posts on a fresh device, and persists opened posts @desktop @mobile', async ({ page }) => {
  let release!: (visit: Visit) => void;
  const pending = new Promise<Visit>(resolve => { release = resolve; });
  await boot(page, () => pending);
  await expectCount(page, 0);
  await expect(page.locator('#m-news-icon')).toHaveAttribute('aria-label', 'News');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead ?? [])).toEqual([]);

  // Four posts are in the guest window; only November 15 and the two of November 19 are on/after the previous visit's day.
  release({ previousVisit: '2026-11-14T23:59:59Z' });
  await expectCount(page, 3);
  await page.click('#m-news-icon');
  await expectCount(page, 2);
  await page.click('#m-news-prev');
  await expectCount(page, 1);
  await page.click('#m-news-prev');
  await expectCount(page, 0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead)).toEqual([NEWEST_NEWS.id, 'v0-16-0', 'v0-15-0']);
  await page.reload();
  await expect(page.locator('#m-profile1')).toHaveClass(/account-signed-in/);
  await expectCount(page, 0);
});

test('unopened posts seen on the home stop counting on a later visit @desktop', async ({ page }) => {
  let previousVisit = '2026-11-10T23:00:00Z';
  await boot(page, async () => ({ previousVisit }));
  await expectCount(page, 6);
  previousVisit = '2026-11-20T12:00:00Z';
  await page.reload();
  await expect(page.locator('#m-profile1')).toHaveClass(/account-signed-in/);
  await expectCount(page, 0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead ?? [])).toEqual([]);
});

for (const [name, visit] of [['first sign-in', {}], ['guest', null]] as const) {
  test(`${name} keeps the guest news window @desktop @mobile`, async ({ page }) => {
    await boot(page, async () => visit);
    await expectCount(page, 4);
    await page.clock.setFixedTime(new Date('2026-11-27T12:00:00Z'));
    await page.reload();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expectCount(page, 0);
  });
}
