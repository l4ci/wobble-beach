import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';

test.use({ locale: 'de-DE' });

// #520: the achievements are their own screen with a yellow title; the level and the way to the next one stand on "My profile".
test('achievements: yellow title instead of the profile widget @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.player, clear: true, now: true });
  await page.reload();
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me');
  await expect(page.locator('#m-me .me-xp')).toBeVisible();
  await page.click('#me-edit');
  await expect(page.locator('#pf-stats-open')).toHaveCount(0);
  await page.click('#pf-back'); await page.click('#me-back');
  await page.click('#m-ach1');
  await expect(page.locator('#m-stats')).toBeVisible();
  await expect(page.locator('#m-stats .me-xp')).toHaveCount(0);
  await expect(page.locator('#m-title')).toHaveText('Erfolge');
  // #2325 T4: the home entry shows the achievements only; the statistics are on My profile (#3076).
  await expect(page.locator('#st-tabs')).toBeHidden();
  await page.click('#st-back');
  await page.click('#m-profile1'); await page.click('#pm-me');
  await expect(page.locator('#m-title')).toHaveText('Mein Profil');
  await expect(page.locator('#m-me #pf-stats [data-stat="wins"]')).toBeVisible();
});
