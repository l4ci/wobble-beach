import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

// #1090: below 360px the dock buttons shrink to 44px; the global button padding must not push the icon off-centre.
test('narrow dock icons are centred in their buttons @desktop', async ({ page }) => {
  await page.addInitScript(preset => { for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value); }, PRESETS.playerGold);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  const buttons = page.locator('.dock button:visible');
  expect(await buttons.count()).toBeGreaterThan(0);
  for (const button of await buttons.all()) {
    const b = (await button.boundingBox())!, icon = (await button.locator('.dock-icon').boundingBox())!;
    expect(Math.abs(icon.x + icon.width / 2 - (b.x + b.width / 2))).toBeLessThan(0.5);
  }
});
