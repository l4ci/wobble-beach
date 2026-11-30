import { expect, test } from '@playwright/test';
import { kontoDocs, PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

test.use({ locale: 'en-US' });

test('konto: own account tag copies the full name and stays hidden for an older server @desktop @mobile', async ({ page }, info) => {
  let tagged = true;
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { document.body.dataset.copiedTag = text; },
    } });
  }, PRESETS.playerAccount);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/account') return route.fulfill({ json: {
      accountId: 'acc1', isAdmin: false, email: 'player@example.test', csrfToken: 'csrf', ...(tagged ? { tag: 4821 } : {}),
    } });
    if (path === '/api/account/board-entry') return route.fulfill({ json: { profileId: 'p1', name: 'Volker', country: 'DE', chosen: true, hidden: false } });
    if (path === '/api/v4/account/saves') return route.fulfill({ json: {
      device: { collection: kontoDocs('Volker', 80, 41, 900), revision: 3, linked: true },
      account: { collection: kontoDocs('Volker', 80, 41, 900), revision: 3 },
    } });
    return route.fulfill({ status: 401, json: {} });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await expectBooted(page);
  await page.locator('#m-profile1').click();
  await page.locator('#pf-tab-account').click();
  await expect(page.locator('#account-tag-value')).toHaveText('Volker#4821');
  await page.locator('#account-tag-copy').focus();
  await page.locator('#account-tag-copy').press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copied-tag', 'Volker#4821');
  await expect(page.locator('#toast .tt')).toHaveText('Player tag copied');
  await expect(page.locator('#pf-account')).toBeVisible();
  await page.screenshot({ path: info.outputPath('account-tag.png') });
  await page.locator('#pf-tab-settings').click();
  await expect(page.locator('#account-tag')).toBeHidden();
  await expect(page.locator('#pf-head')).not.toContainText('#4821');
  await expect(page.locator('#m-profile1')).not.toContainText('#4821');
  tagged = false;
  await page.locator('#pf-tab-account').click();
  await expect(page.locator('#account-tag')).toBeHidden();
  await expect(page.locator('#account-tag-value')).toHaveText('');
});
