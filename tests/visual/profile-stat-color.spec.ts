import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

// #464: the stat numbers on the profile Stats tab use the menu yellow (--sun) with the ink outline, like the other number accents since #343.
test('profile stat numbers use the menu yellow with the ink outline @desktop', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.evaluate((preset) => { localStorage.clear(); for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.reload();
  await page.click('#m-ach1');
  await page.click('#st-tabs [data-tab="stats"]');
  const num = page.locator('#pf-stats .stat b').first();
  await expect(num).toBeVisible();
  const css = await num.evaluate((el) => { const cs = getComputedStyle(el); return { color: cs.color, stroke: cs.webkitTextStrokeColor }; });
  expect(css.color).toBe('rgb(255, 210, 31)');
  expect(css.stroke).toBe('rgb(29, 35, 64)');
});
