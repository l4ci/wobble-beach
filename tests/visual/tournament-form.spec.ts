import { expect, test } from '@playwright/test';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { PRESETS, twoKontoDocs } from './presets';
import { sessionJson, stubApi } from '../support/cloud-api';

/** The form of a new online tournament (#2892) in the real game: what it says about friends follows the answers of the server. */
test.use({ locale: 'en-US' });
for (const [showStatus, text] of [[true, 'Your friends can see the room and join. Everyone else needs your link.'], [false, 'Others join with your link.']] as const) {
  test(`the form promises nothing before the friends list answers, then says who can join (status shown: ${showStatus}) @desktop`, async ({ page }) => {
    const saves = linkedSaves(twoKontoDocs);
    let answer = (): void => {};
    const asked = new Promise<void>(resolve => { answer = resolve; });
    await stubApi(page, { session: sessionJson({ accountId: 'acc1' }), answer: (route, path, request) => {
      if (path.endsWith('/tournament/rooms')) return route.fulfill({ json: { rooms: [] } });
      if (path === '/api/account/board-entry') return route.fulfill({ json: { profileId: 'p1', name: 'Volker', country: 'DE', chosen: true, hidden: false, visibility: 'public', countryChangeAt: null } });
      if (path === '/api/account/friends') return asked.then(() => route.fulfill({ json: { friends: [], incoming: [], outgoing: [], allowRequests: true, showStatus } }));
      return saves(route, path, request);
    } });
    await seedPage(page, { preset: PRESETS.twoProfilesAccount });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/dist-cloud/index.html');
    await settleHome(page);
    await page.evaluate(() => { location.hash = '#/t'; });
    await page.locator('#cup-foot [data-act="create"]').click();
    await expect(page.locator('#cup-open')).toBeVisible();
    await expect(page.locator('#cup-open-note')).toBeHidden();
    answer();
    await expect(page.locator('#cup-open-note')).toHaveText(text);
  });
}
