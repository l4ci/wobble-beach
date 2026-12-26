import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';

// #464: the stat numbers on the profile Stats tab use the menu yellow (--sun) with the ink outline, like the other number accents since #343.
test('profile stat numbers use the menu yellow with the ink outline @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.playerPlayed, clear: true, now: true });
  await page.reload();
  await settleHome(page);
  await page.click('#m-profile1'); await page.click('#pm-me');
  await page.click('#me-stats');   // All my statistics on the own card (#2325 T4)
  const num = page.locator('#pf-stats .stat b').first();
  await expect(num).toBeVisible();
  const css = await num.evaluate((el) => { const cs = getComputedStyle(el); return { color: cs.color, stroke: cs.webkitTextStrokeColor }; });
  expect(css.color).toBe('rgb(255, 210, 31)');
  expect(css.stroke).toBe('rgb(29, 35, 64)');
});
