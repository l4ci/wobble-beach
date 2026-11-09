import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

test.use({ locale: 'de-DE' });

// #520: Stats & Achievements is its own screen with a yellow title; the profile widget (#322) stays on the profile.
test('stats: yellow title instead of the profile widget @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.evaluate((preset) => { localStorage.clear(); for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.reload();
  await page.click('#m-profile1');
  await expect(page.locator('#pf-head')).toBeVisible();
  await page.click('#pf-stats-open');
  await expect(page.locator('#m-stats')).toBeVisible();
  await expect(page.locator('#pf-head')).toBeHidden();
  await expect(page.locator('#st-title')).toHaveText('Statistik');
  await page.click('#st-tabs [data-tab="ach"]');
  await expect(page.locator('#st-title')).toHaveText('Erfolge');
});
