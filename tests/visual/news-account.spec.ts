import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { NEWS_UNREAD, PRESETS, PRESET_NEWS_READ, presetNewsRead } from './presets';
import { NEWS, newestFirst, unreadCount, type NewsEntry } from '../../src/data/news';
import { NEWS_CLOCK } from '../../tools/ui-library/news-contract';
import { expectBooted } from './wait-for-state';
import { sessionJson, stubApi } from '../support/cloud-api';
import { settleHome } from './menu-entry';

type Visit = { previousVisit?: string } | null;

async function boot(page: Page, session: () => Promise<Visit>) {
  await page.clock.setFixedTime(new Date(NEWS_CLOCK));
  await seedPage(page, { preset: PRESETS.player, missing: 'bv.identities' });
  await stubApi(page, { rest: 503, session: async () => {
    const visit = await session();
    return visit === null ? null : sessionJson({ accountId: 'news-player', email: 'news@example.com', ...visit });
  } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await expectBooted(page);
}

async function expectCount(page: Page, count: number) {
  // The badge is a dot; the accessible name carries the number (#3080).
  await expect(page.locator('#m-news-badge')).toHaveJSProperty('hidden', count === 0);
  await expect(page.locator('#m-news-badge')).toHaveText('');
  await expect(page.locator('#m-news-icon')).toHaveAttribute('aria-label', count ? `News, ${count} unread` : 'News');
}

/** Posts on or after the previous visit's day count; the clock sits the day after the newest post. */
const VISIT = '2026-11-14T23:59:59Z';
/** What the account badge counts after `VISIT` with the read set the test boots with, newest first: the order the Older steps open them. */
const accountUnread = (entries: readonly NewsEntry[], read: readonly string[]): NewsEntry[] =>
  newestFirst(entries).filter(post => unreadCount([post], read, NEWS_CLOCK, VISIT) === 1);

test.use({ locale: 'en-US' });

test('the expected account unread list skips the preset read set, also with one more post @desktop @mobile', () => {
  const next = [...NEWS, { ...NEWS[NEWS.length - 1], id: 'next-post' }];   // same day as the newest post: NEWS_CLOCK holds
  for (const entries of [NEWS, next]) {
    const read = presetNewsRead(entries), unread = accountUnread(entries, read);
    expect(unread.filter(post => read.includes(post.id))).toEqual([]);
    expect(unread.map(post => post.id)).toEqual(newestFirst(entries).slice(0, NEWS_UNREAD).map(post => post.id));
  }
});

test('account news waits for the session, excludes older posts on a fresh device, and persists opened posts @desktop @mobile', async ({ page }) => {
  let release!: (visit: Visit) => void;
  const pending = new Promise<Visit>(resolve => { release = resolve; });
  await boot(page, () => pending);
  await expectCount(page, 0);
  await expect(page.locator('#m-news-icon')).toHaveAttribute('aria-label', 'News');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead ?? [])).toEqual(PRESET_NEWS_READ);   // only the preset's own read ids

  const unread = accountUnread(NEWS, PRESET_NEWS_READ);
  expect(unread.length).toBeGreaterThan(1);
  release({ previousVisit: VISIT });
  await expectCount(page, unread.length);
  await settleHome(page);
  await page.click('#m-news-icon');
  for (let left = unread.length - 1; left >= 0; left--) {
    await expectCount(page, left);
    if (left) await page.click('#m-news-prev');
  }
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead)).toEqual([...PRESET_NEWS_READ, ...unread.map(post => post.id)]);
  await page.reload();
  await expect(page.locator('#m-profile1')).toHaveClass(/account-warn/);
  await expectCount(page, 0);
});

test('unopened posts seen on the home stop counting on a later visit @desktop', async ({ page }) => {
  let previousVisit = '2026-11-10T23:00:00Z';
  await boot(page, async () => ({ previousVisit }));
  await expectCount(page, unreadCount(NEWS, PRESET_NEWS_READ, NEWS_CLOCK, previousVisit));
  previousVisit = new Date(NEWS_CLOCK).toISOString();
  await page.reload();
  await expect(page.locator('#m-profile1')).toHaveClass(/account-warn/);
  await expectCount(page, 0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead ?? [])).toEqual(PRESET_NEWS_READ);   // only the preset's own read ids
});

for (const [name, visit] of [['first sign-in', {}], ['guest', null]] as const) {
  test(`${name} keeps the guest news window @desktop @mobile`, async ({ page }) => {
    await boot(page, async () => visit);
    await expectCount(page, unreadCount(NEWS, PRESET_NEWS_READ, NEWS_CLOCK));
    await page.clock.setFixedTime(new Date(NEWS_CLOCK + 7 * 86_400_000));
    await page.reload();
    await expectBooted(page);
    await expectCount(page, 0);
  });
}
