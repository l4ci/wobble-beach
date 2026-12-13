import { expect, test, type Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

async function boot(page: Page, signedIn = true, purist = false): Promise<void> {
  await seedPage(page, { preset: PRESETS.player }, purist => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, purist }));
  }, purist);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/account') return route.fulfill({ status: signedIn ? 200 : 401,
      json: signedIn ? { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' } : {} });
    if (path === '/api/v4/account/referrals') return route.fulfill({ json: { code: 'ABCD2345', link: 'https://wobble-beach.gg/?ref=ABCD2345', unseen: 0, rows: [] } });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await expectBooted(page);
  await expect(page.locator('#m-profile1')).toHaveClass(signedIn ? /account-signed-in/ : /account-signed-out/);
  await page.locator('#m-profile1').click();
  await expect(page.locator('#m-me')).toBeVisible();
}

test.use({ locale: 'en-US' });

test('2372 own profile invites open the invite tab and X returns to the card across tabs @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  const invite = page.getByRole('button', { name: 'Invite friends', exact: true });
  if (info.project.use.hasTouch) await invite.tap(); else await invite.click();
  await expect(page.locator('#pf-tab-invite')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#pf-invite')).toBeVisible();
  await expect(page).toHaveURL(/#\/profile\/invite$/);
  await page.locator('#pf-back').click();
  await expect(page.locator('#m-me')).toBeVisible();
  await expect(page).toHaveURL(/#\/me$/);
  await invite.click();
  await page.locator('#pf-tab-account').click();
  await page.locator('#pf-back').click();
  await expect(page.locator('#m-me')).toBeVisible();
  await expect(page).toHaveURL(/#\/me$/);
});

for (const [name, signedIn, purist] of [['guest', false, false], ['Purist', true, true]] as const) {
  test(`2372 own profile hides Invite friends for a ${name} @desktop @mobile`, async ({ page }) => {
    await boot(page, signedIn, purist);
    await expect(page.locator('#me-invite')).toBeHidden();
    await page.locator('#me-edit').click();
    await expect(page.locator('#pf-pane-settings')).toBeVisible();
    await expect(page.locator('#pf-tab-invite')).toHaveCount(0);
    await page.locator('#pf-back').click();
    await expect(page.locator('#m-me')).toBeVisible();
  });
}
