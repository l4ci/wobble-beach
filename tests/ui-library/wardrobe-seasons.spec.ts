import { openCase } from './open-case';
import { expect, test } from '@playwright/test';

const WOBBLE = ['color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];

for (const [id, seasons] of [
  ['wardrobe-new', []],
  ['wardrobe-seasonal', ['christmas']],
  ['wardrobe-season-overlap', ['christmas', 'winter']],
] as const) test(`wardrobe level 1 cycles with ${seasons.length} active seasons`, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1600 });
  const frame = await openCase(page, id, { query: '&verify=off&viewport=390x844' });
  const expected = ['featured', ...seasons.length ? ['seasons'] : [], 'sets', 'ball', 'wobble'];
  expect(await frame.locator('#inv-cats [data-chip]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip))).toEqual(expected);
  await frame.locator('#inv-cats [data-chip="featured"]').focus();
  for (const entry of [...expected.slice(1), 'featured']) {
    await page.keyboard.press('ArrowRight');
    await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', entry);
    await expect(frame.locator(`#inv-cats [data-chip="${entry}"]`)).toBeFocused();
    await expect(frame.locator('#inv-grid > .inv-countdown')).toHaveCount(entry === 'seasons' ? 1 : 0);
    // Only Wobble, and Seasons while two seasons run, open a second row.
    const second = frame.locator('#inv-subcats:not([hidden]) [data-chip]');
    if (entry === 'wobble') expect(await second.evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip))).toEqual(WOBBLE);
    else if (entry === 'seasons' && seasons.length > 1) expect(await second.evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip))).toEqual(seasons.map(s => `seasonal:${s}`));
    else await expect(second).toHaveCount(0);
    // Seasons shows the season last shown: the one the case opened on (Christmas alone, Winter when two run).
    if (entry === 'seasons') {
      const [shown, other] = seasons.length > 1 ? ['icingoutfit', 'treestar'] : ['treestar', 'icingoutfit'];
      await expect(frame.locator(`[data-part="${shown}"]`)).toHaveCount(1);
      await expect(frame.locator(`[data-part="${other}"]`)).toHaveCount(0);
    }
  }
  if (seasons.length > 1) {
    await frame.locator('#inv-cats [data-chip="seasons"]').click();
    await frame.locator('#inv-subcats [data-chip="seasonal:christmas"]').click();
    await expect(frame.locator('#inv-subcats [aria-selected="true"]')).toHaveAttribute('data-chip', 'seasonal:christmas');
    await expect(frame.locator('[data-part="treestar"]')).toHaveCount(1);
    await expect(frame.locator('[data-part="icingoutfit"]')).toHaveCount(0);
    await frame.locator('#inv-cats [data-chip="sets"]').click();
    await frame.locator('#inv-cats [data-chip="seasons"]').click();   // Seasons returns to the season last shown
    await expect(frame.locator('#inv-subcats [aria-selected="true"]')).toHaveAttribute('data-chip', 'seasonal:christmas');
  }
  await frame.locator('#inv-cats [data-chip="wobble"]').click();
  await frame.locator('#inv-subcats [data-chip="color"]').focus();
  await page.keyboard.press('End');
  await expect(frame.locator('#inv-subcats [aria-selected="true"]')).toHaveAttribute('data-chip', 'body');
  await page.keyboard.press('Home');
  await expect(frame.locator('#inv-subcats [aria-selected="true"]')).toHaveAttribute('data-chip', 'color');
  await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', 'wobble');
});

test('owned seasonal tiles remain selectable next to unowned offers', async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-seasonal', { query: '&verify=off&viewport=390x844' });
  await expect(frame.locator('.inv-tile:not(.locked) [data-part="santahat"]')).toHaveCount(1);
  await expect(frame.locator('.inv-tile.locked [data-part="ball:present"]')).toHaveCount(1);
  await expect(frame.locator('#inv-grid > .inv-countdown')).toContainText('3d 04:12:09');
  await frame.locator('#inv-cats [data-chip="wobble"]').click();
  await frame.locator('#inv-subcats [data-chip="head-top"]').click();
  await expect(frame.locator('[data-part="santahat"]')).toHaveCount(1);
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await expect(frame.locator('[data-part="ball:present"]')).toHaveCount(0);
});
