import { openCase as navigateCase } from './open-case';
import { expect, test } from '@playwright/test';

for (const [id, seasons] of [
  ['shop-featured-out-of-season', []],
  ['shop-featured-in-season', ['winter']],
  ['shop-overlapping-seasons', ['christmas', 'winter']],
] as const) test(`shop season tabs: default and key cycling with ${seasons.length} active seasons (#1817)`, async ({ page }) => {
  await navigateCase(page, id, { query: '&verify=off&viewport=390x844' });
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  // Every entry opens on New in production. The overlap case is displayed on Winter for visual inspection.
  await frame.locator('#shop-cats [data-chip="featured"]').click();
  await expect(frame.locator('#shop-cats .on')).toHaveAttribute('data-chip', 'featured');
  const expected = ['featured', ...seasons.map(id => `seasonal:${id}`)];
  await expect(frame.locator('#shop-cats [data-chip]')).toHaveCount(expected.length);
  await frame.locator('#shop-cats [data-chip="featured"]').focus();
  for (const id of [...expected.slice(1), 'featured']) {
    await page.keyboard.press('ArrowRight');
    await expect(frame.locator('#shop-cats .on')).toHaveAttribute('data-chip', id);
    await expect(frame.locator(`#shop-cats [data-chip="${id}"]`)).toBeFocused();
    await expect(frame.locator('#shop-grid > .shop-countdown')).toHaveCount(id.startsWith('seasonal:') ? 1 : 0);
    await expect(frame.locator('.shopitem .shop-countdown')).toHaveCount(0);
    if (id === 'seasonal:christmas') {
      await expect(frame.locator('[data-part="treestar"]')).toBeVisible();
      await expect(frame.locator('[data-part="santahat"]')).toHaveCount(0);
    }
    if (id === 'seasonal:winter') {
      await expect(frame.locator('[data-part="santahat"]')).toBeVisible();
      await expect(frame.locator('[data-part="treestar"]')).toHaveCount(0);
    }
  }
  await page.keyboard.press('End');
  await expect(frame.locator('#shop-cats .on')).toHaveAttribute('data-chip', expected.at(-1)!);
  await page.keyboard.press('Home');
  await expect(frame.locator('#shop-cats .on')).toHaveAttribute('data-chip', 'featured');
});

test('shop-overlapping-seasons verifies its named tabs and single timer in the library (#1817)', async ({ page }) => {
  await navigateCase(page, 'shop-overlapping-seasons', { query: '&viewport=390x844' });
  await expect(page.locator('#expectations [data-status="pass"]')).toHaveCount(3);
  await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
});

// #2079: season tabs follow "Show owned items in the shop" like New.
for (const id of ['shop-seasonal-owned-shown', 'shop-seasonal-owned-hidden']) {
  test(`${id} verifies the bought Santa hat on the winter tab in the library (#2079)`, async ({ page }) => {
    await navigateCase(page, id, { query: '&viewport=390x844' });
    await expect(page.locator('#expectations [data-status="pass"]')).toHaveCount(1);   // one row per state
    await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
  });
}
