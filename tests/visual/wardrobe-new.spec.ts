import { expect, test } from '@playwright/test';
import { bootPage } from './boot-page';
import { PRESETS, unlockedWardrobe } from './presets';
import { pickTab } from './wardrobe-tabs';

test('gold opens New: try-on, buy and wear preserve the wardrobe opener @desktop @mobile', async ({ page }) => {
  await bootPage(page, { preset: unlockedWardrobe(PRESETS.playerGold), clock: 'deterministic' });
  await page.addStyleTag({ content: '*, *::before, *::after { animation:none !important; transition:none !important; }' });
  await page.locator('#m-gold').click();
  await page.evaluate(() => window.__tick(25));
  await expect(page.locator('#m-inventory')).toBeVisible();
  await expect(page.locator('#inv-cats > .chip').first()).toHaveAttribute('data-chip', 'featured');
  await expect(page.locator('#inv-cats [data-chip="featured"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#m-shop, #m-shop1')).toHaveCount(0);

  const savedParts = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts as string[]);
  await page.locator('#inv-grid [data-part="sweatband"]').click();
  expect(await savedParts()).not.toContain('sweatband');
  const price = Number((await page.locator('#inv-buy-price').textContent())!.match(/\d+/)![0]);
  const gold = Number(await page.locator('#inv-gold').textContent());
  expect(price).toBeLessThanOrEqual(gold);
  await page.locator('#inv-buy').click();
  await expect.poll(savedParts).toContain('sweatband');
  await expect(page.locator('#inv-gold')).toHaveText(String(gold - price));

  await page.locator('#inv-back').click();
  await page.locator('#m-inv1').click();
  // The wardrobe opens where the player left it (#2608): New, as the gold chip opened it.
  await expect(page.locator('#inv-cats [data-chip="featured"]')).toHaveAttribute('aria-selected', 'true');
  await pickTab(page, 'head-top');
  await page.locator('#inv-grid [data-part="sweatband"]').click(); // removes the worn sweatband
  await expect.poll(savedParts).not.toContain('sweatband');
  await page.locator('#inv-back').click();
  await page.locator('#m-gold').click();
  await expect(page.locator('#inv-grid .inv-tile:has([data-part="sweatband"])')).not.toHaveClass(/locked/);
  await page.locator('#inv-grid [data-part="sweatband"]').click();
  await expect(page.locator('#inv-buy')).toBeEnabled();
  await page.locator('#inv-buy').click();
  await expect.poll(savedParts).toContain('sweatband');
  await expect(page.locator('#inv-gold')).toHaveText(String(gold - price));
});
