import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`wardrobe New at ${width}x${height}: owned items stay, try-on buys and owned items wear`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openCase(page, 'wardrobe-new', { frame: true, query: 'verify=off' });
    await expect(page.locator('#inv-cats > .chip').first()).toHaveAttribute('data-chip', 'featured');
    await expect(page.locator('#inv-cats [data-chip="featured"]')).toHaveAttribute('aria-selected', 'true');
    const necklace = page.locator('#inv-grid .inv-tile:has([data-part="shellnecklace"])');
    await expect(necklace).not.toHaveClass(/locked/);
    await expect(necklace).not.toHaveClass(/\bon\b/);
    const hat = page.locator('#inv-grid .inv-tile:has([data-part="sellerhat"])');
    await expect(hat).toHaveClass(/locked/);
    const gold = Number(await page.locator('#inv-gold').textContent());
    await hat.locator('button').click();
    await expect(page.locator('#inv-buy')).toBeEnabled();
    const price = Number((await page.locator('#inv-buy-price').textContent())!.replace(/\D/g, ''));
    expect(price).toBeGreaterThan(0);
    await expect(page.locator('#inv-gold')).toHaveText(String(gold));
    await page.locator('#inv-buy').click();
    await expect(hat).not.toHaveClass(/locked/);
    await expect(hat).toHaveClass(/\bon\b/);
    await expect(page.locator('#inv-gold')).toHaveText(String(gold - price));
    await necklace.locator('button').click();
    await expect(page.locator('#inv-buy')).toHaveText('Anlegen');
    await page.locator('#inv-buy').click();
    await expect(necklace).toHaveClass(/\bon\b/);
    await expect(page.locator('#inv-gold')).toHaveText(String(gold - price));
  });
}

for (const state of ['new-first', 'owned', 'locked', 'preview', 'bought', 'worn']) {
  test(`wardrobe New verifies ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'wardrobe-new', state);
  });
}

test('wardrobe keeps one scrolling tab row on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openCase(page, 'wardrobe-sheet', { frame: true, query: 'verify=off' });
  const rows = await page.locator('#inv-cats .chip').evaluateAll(chips => new Set(chips.map(chip => Math.round(chip.getBoundingClientRect().top))).size);
  expect(rows).toBe(1);
});
