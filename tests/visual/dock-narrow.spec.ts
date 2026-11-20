import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

// #1090 / #1126: at 320px the bottom-bar entries are narrow; the global button padding must not push the icon off-centre.
test('narrow bottom-bar icons are centred in their buttons @desktop', async ({ page }) => {
  await page.addInitScript(preset => { for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value); }, PRESETS.playerGold);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/dist/index.html');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });   // the bar flies in
  const buttons = page.locator('.home-nav-side > button:visible');
  expect(await buttons.count()).toBeGreaterThan(0);
  for (const button of await buttons.all()) {
    const b = (await button.boundingBox())!, icon = (await button.locator('.dock-icon').boundingBox())!;
    expect(Math.abs(icon.x + icon.width / 2 - (b.x + b.width / 2))).toBeLessThan(0.5);
  }
});
