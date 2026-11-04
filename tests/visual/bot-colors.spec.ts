import { expect, test, type Locator } from '@playwright/test';
import { PRESETS } from './presets';

test.use({ locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto('/dist/index.html');
  await page.locator('#m-playbig').click();
  await page.locator('.modebtn[data-mode="bots"]').click();
});

test('bot setup hides both color pickers and the color heading @desktop @mobile', async ({ page }) => {
  const visible = await page.locator('#c-col1 button:visible, #c-col2 button:visible, #m-slots .sw button:visible').count();
  console.log(`Bot setup visible color buttons: ${visible}`);
  expect(visible).toBe(0);
  await expect(page.locator('[data-i18n="menu.setup.colors"]')).toBeHidden();
});

test('both bots roll their color at match start @desktop @mobile', async ({ page }) => {
  // Pin the boundary RNG after setup: the last available colors are black and gray.
  await page.evaluate(() => { Math.random = () => 0.999; });
  await page.locator('#m-play').click();
  await page.locator('#menubtn').click();
  await page.locator('#p-setup').click();
  const colors = await page.locator('#m-vs i, #m-vs em').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).color));
  expect(new Set(colors)).toEqual(new Set(['rgb(42, 45, 58)', 'rgb(142, 154, 168)']));
});

test('human profile and guest color pickers remain usable after bot setup @desktop @mobile', async ({ page, isMobile }) => {
  const activate = (target: Locator) => isMobile ? target.tap() : target.click();
  await page.locator('#m-back').click();
  await page.locator('.modebtn[data-mode="bot"]').click();
  await page.locator('#pf-edit1').click();
  const red = page.locator('#pf-color button[title="Rot"]');
  await activate(red);
  await expect(red).toHaveClass(/\bon\b/);
  await page.locator('#pf-back').click();
  await expect(page.locator('#m-vs i')).toHaveCSS('color', 'rgb(230, 57, 70)');
  // Local play is available on a touch device with a connected mouse, as in the setup scenarios.
  await page.evaluate(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = q => q === '(any-hover:hover)' ? { ...match(q), matches: true } as MediaQueryList : match(q);
  });
  await page.locator('#m-back').click();
  // Reopen mode selection so it projects the newly connected input capability.
  await page.locator('#m-sub-back').click();
  await page.locator('#m-playbig').click();
  await page.locator('.modebtn[data-mode="2p"]').click();
  const guest = page.locator('#m-slots .slot').nth(1);
  const green = guest.locator('.sw button[title="Grün"]');
  await activate(green);
  await expect(green).toHaveClass(/\bon\b/);
  await expect(page.locator('#m-vs em')).toHaveCSS('color', 'rgb(46, 204, 113)');
});
