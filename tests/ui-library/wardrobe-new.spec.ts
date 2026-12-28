import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`wardrobe New at ${width}x${height}: owned items stay, try-on buys and owned items wear`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openCase(page, 'wardrobe-new', { frame: true, query: 'verify=off' });
    await expect(page.locator('#inv-cats > .chip').first()).toHaveAttribute('data-chip', 'featured');
    await expect(page.locator('#inv-cats [data-chip="featured"]')).toHaveAttribute('aria-selected', 'true');
    const marble = page.locator('#inv-grid .inv-tile:has([data-part="ball:marble"])');
    await expect(marble).not.toHaveClass(/locked/);
    await expect(marble).not.toHaveClass(/\bon\b/);
    const yarn = page.locator('#inv-grid .inv-tile:has([data-part="ball:yarn"])');
    await expect(yarn).toHaveClass(/locked/);
    const gold = Number(await page.locator('#inv-gold').textContent());
    await yarn.locator('button').click();
    await expect(page.locator('#inv-buy')).toBeEnabled();
    const price = Number((await page.locator('#inv-buy-price').textContent())!.replace(/\D/g, ''));
    expect(price).toBeGreaterThan(0);
    await expect(page.locator('#inv-gold')).toHaveText(String(gold));
    await page.locator('#inv-buy').click();
    await expect(yarn).not.toHaveClass(/locked/);
    await expect(yarn).toHaveClass(/\bon\b/);
    await expect(page.locator('#inv-gold')).toHaveText(String(gold - price));
    await marble.locator('button').click();
    await expect(page.locator('#inv-buy')).toHaveText('Anlegen');
    await page.locator('#inv-buy').click();
    await expect(marble).toHaveClass(/\bon\b/);
    await expect(page.locator('#inv-gold')).toHaveText(String(gold - price));
  });
}

for (const state of ['new-first', 'owned', 'locked', 'preview', 'bought', 'worn']) {
  test(`wardrobe New verifies ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'wardrobe-new', state);
  });
}

test('wardrobe stands its categories in one column on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openCase(page, 'wardrobe-sheet', { frame: true, query: 'verify=off' });
  const chips = await page.locator('#inv-cats .chip').evaluateAll(chips => chips.map(chip => { const r = chip.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top) }; }));
  expect(chips.length).toBeGreaterThan(8);
  expect(new Set(chips.map(chip => chip.left)).size, 'one column').toBe(1);
  expect(new Set(chips.map(chip => chip.top)).size, 'one button on each line').toBe(chips.length);
});
