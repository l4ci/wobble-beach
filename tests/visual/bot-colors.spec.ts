import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Locator } from '../support/test';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

test.use({ locale: 'de-DE' });
test.beforeEach(async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist/index.html');
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bots"]');
});

test('bot setup hides both color pickers and the color heading @desktop @mobile', async ({ page }) => {
  const visible = await page.locator('#c-col1 button:visible, #c-col2 button:visible, #m-slots .sw button:visible').count();
  console.log(`Bot setup visible color buttons: ${visible}`);
  expect(visible).toBe(0);
  await expect(page.locator('[data-i18n="menu.setup.colors"]')).toBeHidden();
});

test('both bots roll their color at match start @desktop @mobile', async ({ page }) => {
  // Pin the boundary RNG after setup: the final pair is now Ice cream trio and Falling leaves.
  await page.evaluate(() => { Math.random = () => 0.999; });
  await page.locator('#m-play').click();
  await page.locator('#menubtn').click();
  // The ring around each figure carries the player's colour (#3259).
  const colors = await page.locator('#p-overview .pause-avatar').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).borderTopColor));
  expect(new Set(colors)).toEqual(new Set(['rgb(255, 169, 198)', 'rgb(245, 185, 66)']));
});

test('human profile and guest color pickers remain usable after bot setup @desktop @mobile', async ({ page, isMobile }) => {
  const activate = (target: Locator) => isMobile ? target.tap() : target.click();
  // The profile colour is chosen in the wardrobe Colour category (the editor row was removed).
  // Bots setup, back to the main menu, then the colour change: no bot-mode visit in between (#511).
  await page.locator('#m-back').click();
  await page.locator('#m-sub-back').click();
  await activate(page.locator('#m-inv1'));
  await activate(page.locator('[data-chip="color"]'));
  const red = page.locator('.inv-main[data-part="Rot"]');
  await activate(red);
  await activate(page.locator('#inv-buy'));   // selecting only previews; Equip wears it (#1237)
  await expect(red).toHaveAttribute('aria-pressed', 'true');
  await activate(page.locator('#inv-back'));
  await page.locator('#m-playbig').click();
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await expect(page.locator('#m-vs .pl').first().locator('.dot')).toHaveCSS('background-color', 'rgb(230, 57, 70)');
  // Local play is available on a touch device with a connected mouse, as in the setup scenarios.
  await page.evaluate(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = q => {
      const result = match(q);
      if (q === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });   // a copy would lose the methods
      return result;
    };
  });
  await page.locator('#m-back').click();
  // Reopen mode selection so it projects the newly connected input capability.
  await page.locator('#m-sub-back').click();
  await page.locator('#m-playbig').click();
  await clickTile(page, '.modebtn[data-mode="2p"]');
  const guest = page.locator('#m-slots .slot').nth(1);
  const green = guest.locator('.sw button[title="Grün"]');
  await activate(green);
  await expect(green).toHaveClass(/\bon\b/);
  await expect(page.locator('#m-vs .pl').last().locator('.dot')).toHaveCSS('background-color', 'rgb(46, 204, 113)');
});
