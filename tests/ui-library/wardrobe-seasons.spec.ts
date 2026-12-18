import { openCase } from './open-case';
import { expect, test } from '@playwright/test';

for (const [id, seasons] of [
  ['wardrobe-new', []],
  ['wardrobe-seasonal', ['christmas']],
  ['wardrobe-season-overlap', ['christmas', 'winter']],
] as const) test(`wardrobe tabs cycle with ${seasons.length} active seasons`, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1600 });
  const frame = await openCase(page, id, { query: '&verify=off&viewport=390x844' });
  const expected = ['featured', ...seasons.map(id => `seasonal:${id}`), 'sets', 'color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];
  expect(await frame.locator('#inv-cats [data-chip]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip))).toEqual(expected);
  await frame.locator('#inv-cats [data-chip="featured"]').focus();
  for (const tab of [...expected.slice(1), 'featured']) {
    await page.keyboard.press('ArrowRight');
    await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', tab);
    await expect(frame.locator(`#inv-cats [data-chip="${tab}"]`)).toBeFocused();
    await expect(frame.locator('#inv-grid > .inv-countdown')).toHaveCount(tab.startsWith('seasonal:') ? 1 : 0);
    if (tab === 'seasonal:christmas') {
      await expect(frame.locator('[data-part="treestar"]')).toHaveCount(1);
      await expect(frame.locator('[data-part="icingoutfit"]')).toHaveCount(0);
    }
    if (tab === 'seasonal:winter') {
      await expect(frame.locator('[data-part="icingoutfit"]')).toHaveCount(1);
      await expect(frame.locator('[data-part="treestar"]')).toHaveCount(0);
    }
  }
  await page.keyboard.press('End');
  await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', 'body');
  await page.keyboard.press('Home');
  await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', 'featured');
});

test('owned seasonal tiles remain selectable next to unowned offers', async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-seasonal', { query: '&verify=off&viewport=390x844' });
  await expect(frame.locator('.inv-tile:not(.locked) [data-part="santahat"]')).toHaveCount(1);
  await expect(frame.locator('.inv-tile.locked [data-part="ball:present"]')).toHaveCount(1);
  await expect(frame.locator('#inv-grid > .inv-countdown')).toContainText('3d 04:12:09');
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await expect(frame.locator('[data-part="santahat"]')).toHaveCount(1);
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await expect(frame.locator('[data-part="ball:present"]')).toHaveCount(0);
});
