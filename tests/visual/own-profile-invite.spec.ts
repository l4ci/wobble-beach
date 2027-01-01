import { expect, test, type Page } from '../support/test';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { kontoDocs, PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { sessionJson, stubApi } from '../support/cloud-api';
import { settleHome } from './menu-entry';

async function boot(page: Page, signedIn = true, purist = false): Promise<void> {
  await seedPage(page, { preset: signedIn ? PRESETS.playerAccount : PRESETS.player }, purist => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, purist }));
  }, purist);
  const saves = linkedSaves(kontoDocs('Volker', 80, 41, 900));
  await stubApi(page, { session: signedIn ? sessionJson({ accountId: 'acc1' }) : null, answer: (route, path, request) => {
    if (path === '/api/v4/account/referrals') return route.fulfill({ json: { code: 'ABCD2345', link: 'https://wobble-beach.gg/?ref=ABCD2345', unseen: 0, rows: [] } });
    return saves(route, path, request);
  } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await expectBooted(page);
  await expect(page.locator('#m-profile1')).toHaveClass(signedIn ? /account-synced/ : /account-signed-out/);
  await settleHome(page);
}

test.use({ locale: 'en-US' });

test('2372 Friends invites a friend and its X returns home; "My profile" has no invite of its own @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  await page.locator('#m-profile1').click(); await page.locator('#pm-me').click();
  await expect(page.locator('#m-me')).toBeVisible();
  await expect(page.locator('#m-me').getByRole('button', { name: 'Invite friends', exact: true })).toHaveCount(0);
  await page.locator('#me-back').click();
  const friends = page.locator('#m-friends1');
  if (info.project.use.hasTouch) await friends.tap(); else await friends.click();
  await page.locator('#fr-tab-invite').click();
  await expect(page.locator('#fr-invite')).toBeVisible();
  await expect(page.locator('#fr-invite')).toContainText('Your invite link');
  await expect(page).toHaveURL(/#\/friends$/);
  await page.locator('#fr-back').click();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
});

for (const [name, signedIn, purist] of [['guest', false, false], ['Purist', true, true]] as const) {
  test(`2372 Friends hides the invite for a ${name} @desktop @mobile`, async ({ page }) => {
    await boot(page, signedIn, purist);
    await page.locator('#m-friends1').click();
    await expect(page.locator(signedIn ? '#fr-tabs' : '#fr-body .fr-pitch')).toBeVisible();
    await expect(page.locator('#fr-invite')).toBeHidden();
  });
}
