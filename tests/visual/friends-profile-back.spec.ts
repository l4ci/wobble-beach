import { expect, test, type Page } from '../support/test';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { PRESETS, twoKontoDocs } from './presets';
import { sessionJson, stubApi } from '../support/cloud-api';

test.use({ locale: 'en-US' });

const FRIENDS = Array.from({ length: 24 }, (_, i) => ({ publicId: `Friend${String(i).padStart(16, '0')}`, name: `Friend ${i}`, country: 'DE', level: 3, look: null, score: { won: i, lost: 1 } }));
const LAST = FRIENDS[23]!.publicId;

/** The friends list of a signed-in player with 24 friends. Every profile answers 404, as for a friend with a private one. */
async function openFriends(page: Page, query = ''): Promise<void> {
  const saves = linkedSaves(twoKontoDocs);
  await stubApi(page, { session: sessionJson({ accountId: 'acc1' }), rest: 503, answer: (route, path, request) => {
    if (path === '/api/account/friends') return route.fulfill({ json: { friends: FRIENDS, incoming: [], outgoing: [], allowRequests: true, showStatus: true } });
    if (path.startsWith('/api/profiles/')) return route.fulfill({ status: 404, json: { error: 'not-found' } });
    return saves(route, path, request);
  } });
  await seedPage(page, { preset: PRESETS.twoProfilesAccount });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/dist-cloud/index.html${query}#/friends`);
  await expect(page.locator('#fr-list .fr-row')).toHaveCount(24);
}
const top = (page: Page): Promise<number> => page.locator('#m-friends').evaluate(el => el.scrollTop);

for (const by of ['menu', 'name'] as const) test(`2987 Back from a profile opened by the ${by} returns to the same place in the list @desktop @mobile`, async ({ page }) => {
  await openFriends(page);
  for (const leave of ['X', 'Back'] as const) {
    await page.locator(`#fr-menu-${LAST}`).scrollIntoViewIfNeeded();
    const before = await top(page);
    expect(before).toBeGreaterThan(200);
    if (by === 'menu') { await page.click(`#fr-menu-${LAST}`); await page.click('.popup-menu [data-entry="profile"]'); }
    else await page.click(`#fr-list a[href="#/p/${LAST}"]`);
    await expect(page.locator('#m-player')).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#/p/${LAST}`);
    await expect(page.locator('#pl-body')).toContainText('This profile does not exist or is not public.');
    if (leave === 'X') await page.click('#pl-back'); else await page.goBack();
    await expect(page.locator('#m-friends'), leave).toBeVisible();
    await expect(page.locator('.popup-menu'), leave).toHaveCount(0);
    await expect.poll(async () => Math.abs(await top(page) - before), { message: leave }).toBeLessThanOrEqual(1);
  }
});

test('2987 Escape closes the menu first and keeps the list; a profile opened by the keyboard gives the focus back to the dots @desktop', async ({ page }) => {
  await openFriends(page);
  const dots = page.locator(`#fr-menu-${LAST}`);
  await dots.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('.popup-menu a')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.popup-menu')).toHaveCount(0); await expect(page.locator('#m-friends')).toBeVisible(); await expect(dots).toBeFocused();
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await expect(page.locator('#m-player')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-friends')).toBeVisible(); await expect(dots).toBeFocused();
});

// The card of a profile comes with the profile page, not with the list (#3260): the first press may have to wait for it.
const PLAYER_PAGE = /\/assets\/player-[\w-]{8}\.js$/;
test('a profile opens from the list only once its page has loaded, also after a second press @desktop', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let asked = 0;
  await page.route(PLAYER_PAGE, async route => { asked++; await held; await route.continue(); });
  await openFriends(page, '?wblazy=1');
  expect(asked).toBe(0);
  const name = page.locator(`#fr-list a[href="#/p/${LAST}"]`);
  await name.click(); await name.click();
  await expect.poll(() => asked).toBe(1);
  await expect(page.locator('#m-friends')).toBeVisible();
  await expect(page.locator('#m-player')).toHaveCount(0);
  release();
  await expect(page.locator('#pl-body')).toContainText('This profile does not exist or is not public.');
  await page.click('#pl-back');
  await expect(page.locator('#m-friends')).toBeVisible();
});
