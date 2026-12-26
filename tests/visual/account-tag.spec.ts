import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { kontoDocs, PRESETS } from './presets';
import { settleHome } from './menu-entry';
import { sessionJson, stubApi } from '../support/cloud-api';

test.use({ locale: 'en-US' });

test('konto: own account tag copies the full name and stays hidden for an older server @desktop @mobile', async ({ page }, info) => {
  let tagged = true;
  await seedPage(page, { preset: PRESETS.playerAccount }, () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { document.body.dataset.copiedTag = text; },
    } });
  });
  await stubApi(page, { session: () => sessionJson({ accountId: 'acc1', email: 'player@example.test', ...(tagged ? { tag: 4821 } : {}) }), answer: (route, path) => {
    if (path === '/api/account/board-entry') return route.fulfill({ json: { profileId: 'p1', name: 'Volker', country: 'DE', chosen: true, hidden: false } });
    if (path === '/api/v4/account/saves') return route.fulfill({ json: {
      device: { collection: kontoDocs('Volker', 80, 41, 900), revision: 3, linked: true },
      account: { collection: kontoDocs('Volker', 80, 41, 900), revision: 3 },
    } });
    return undefined;
  } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await settleHome(page);
  await page.locator('#m-profile1').click(); await page.locator('#pm-account').click();
  await expect(page.locator('#account-tag-value')).toHaveText('Volker#4821');
  await page.locator('#account-tag-copy').focus();
  await page.locator('#account-tag-copy').press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copied-tag', 'Volker#4821');
  await expect(page.locator('#toast .tt')).toHaveText('Player tag copied');
  await expect(page.locator('#m-account')).toBeVisible();
  await page.screenshot({ path: info.outputPath('account-tag.png') });
  await page.locator('#ac-back').click();
  await expect(page.locator('#account-tag')).toBeHidden();
  await expect(page.locator('#m-profile1')).not.toContainText('#4821');
  await page.locator('#m-profile1').click(); await page.locator('#pm-me').click();
  await expect(page.locator('#me-body')).toContainText('Volker');
  await expect(page.locator('#me-body')).not.toContainText('#4821');
  await page.locator('#me-back').click();
  tagged = false;
  await page.locator('#m-profile1').click(); await page.locator('#pm-account').click();
  await expect(page.locator('#account-tag')).toBeHidden();
  await expect(page.locator('#account-tag-value')).toHaveText('');
});
