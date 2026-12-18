import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';
import { pickTab } from '../visual/wardrobe-tabs';

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`2316 body Pebble borders and prices at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openCase(page, 'wardrobe-owned', { frame: true, query: 'state=owned&verify=off' });
    await pickTab(page, 'body');
    for (const id of ['overalls', 'swimring', 'stripedswimsuit', 'lifevest', 'apron', 'boardshorts', 'volleyballjersey']) {
      const button = page.locator(`.inv-main[data-part="${id}"]`);
      await expect(button.locator('..')).toHaveAttribute('data-rarity', 'pebble');
      await button.click();
      await expect(page.locator('#inv-foot .rarity-pill')).toHaveAccessibleName('Kiesel');
      await expect(page.locator('#inv-foot .item-foot-price')).toContainText('60');
    }
  });

  test(`2324 gold cap lock names level 15 at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'wardrobe-variant-bar', 'bar-level-lock');
    await expect(page.locator('#inv-vbar .vsw:has(.inv-sw[data-id="cap:gold"]) small')).toContainText('15');
  });
}

for (const [id, full, price, saving] of [['chef', 190, 152, 38], ['tourist', 260, 208, 52], ['surfer', 210, 168, 42], ['champion', 230, 184, 46]] as const) {
  test(`2316 ${id} set shows its repriced total and saving`, async ({ page }) => {
    await openCase(page, 'wardrobe-sets-out-of-season', { frame: true, query: 'verify=off' });
    const card = page.locator(`.inv-set[data-set="${id}"]`);
    await expect(card.locator('.inv-set-prices s')).toHaveText(`${full} Gold`);
    await expect(card.locator('.inv-set-prices > span')).toContainText(String(price));
    await card.locator('button[data-buy-set]').click();
    await expect(page.locator('#inv-foot .item-foot-price')).toContainText(String(price));
    await expect(page.locator('#inv-foot .item-foot-save')).toContainText(String(saving));
  });
}

test('2324 profile next reward names level 15 after the headband', async ({ page }) => {
  await openVerifiedFrame(page, 'profile-settings', 'next-milestone');
  await expect(page.locator('#pf-head .xpline.milestone')).toContainText('Level 15');
});

test('2324 result card grants the cap at level 15', async ({ page }) => {
  await openVerifiedFrame(page, 'game-over-awards', 'milestone');
  await expect(page.locator('.award .lvnum .new')).toHaveText('15');
  await expect(page.locator('.award .awline.levelgold')).toContainText('300');
  await expect(page.locator('.award .awline.levelitem')).toHaveText('Neu: Kappe (Gold)');
});
