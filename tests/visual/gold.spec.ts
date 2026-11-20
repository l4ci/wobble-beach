import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS, waitForBuildBoot } from './wait-for-state';
import { finishAnimations } from './scenarios';

test('Gold wardrobe swatch carries the metallic treatment and the 1000 price @desktop @mobile', async ({ page }) => {
  await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS.playerGold);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, BOOT_TIMEOUT_MS);
  await page.evaluate(() => window.__tick(5));
  await page.locator('#m-inv1').click();
  await finishAnimations(page);
  await page.evaluate(() => window.__tick(30));
  await page.locator('[data-chip="color"]').click();
  const gold = page.locator('.inv-main[data-part="Gold"]');
  await expect(gold.locator('.inv-color')).toHaveCSS('background-image', /linear-gradient/);
  await expect(page.locator('.inv-main[data-part="Gelb"] .inv-color')).toHaveCSS('background-image', 'none');
  await gold.click();
  await expect(page.locator('#inv-buy-price')).toContainText('1000');
  await expect(page.locator('#inv-buybar')).toBeVisible();
});
