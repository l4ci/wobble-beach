import { openCase } from './open-case';
import { expect, test } from '@playwright/test';

const ITEMS = ['ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];

for (const [id, seasons] of [
  ['wardrobe-new', []],
  ['wardrobe-seasonal', ['christmas']],
  ['wardrobe-season-overlap', ['christmas', 'winter']],
] as const) test(`the category column with ${seasons.length} active seasons: arrows walk it, only two seasons open their own row`, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1600 });
  const frame = await openCase(page, id, { query: '&verify=off&viewport=844x390' });
  const expected = ['featured', ...seasons.length ? ['seasons'] : [], 'sets', ...ITEMS];
  expect(await frame.locator('#inv-cats [data-chip]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip))).toEqual(expected);
  await frame.locator('#inv-cats [data-chip="featured"]').focus();
  for (const entry of expected.slice(1)) {
    await page.keyboard.press('ArrowDown');
    await expect(frame.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', entry);
    await expect(frame.locator(`#inv-cats [data-chip="${entry}"]`)).toBeFocused();
    await expect(frame.locator('#inv-grid > .inv-countdown')).toHaveCount(entry === 'seasons' ? 1 : 0);
    // Only Seasons, while two seasons run, opens a row above the items.
    const second = frame.locator('#inv-subcats:not([hidden]) [data-chip]');
    if (entry === 'seasons' && seasons.length > 1) expect(await second.evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip))).toEqual(seasons.map(s => `seasonal:${s}`));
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
  await frame.locator('#inv-cats [data-chip="color"]').click();
  await frame.locator('#inv-cats [data-chip="color"]').focus();
  for (const [key, entry] of [['End', 'body'], ['ArrowDown', 'body'], ['Home', 'featured']] as const) {   // the column does not wrap
    await page.keyboard.press(key);
    await expect(frame.locator('#inv-cats [aria-selected="true"]'), key).toHaveAttribute('data-chip', entry);
  }
});

test('owned seasonal tiles remain selectable next to unowned offers', async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-seasonal', { query: '&verify=off&viewport=844x390' });
  await expect(frame.locator('.inv-tile:not(.locked) [data-part="santahat"]')).toHaveCount(1);
  await expect(frame.locator('.inv-tile.locked [data-part="ball:present"]')).toHaveCount(1);
  await expect(frame.locator('#inv-grid > .inv-countdown')).toContainText('3d 04:12:09');
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await expect(frame.locator('[data-part="santahat"]')).toHaveCount(1);
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await expect(frame.locator('[data-part="ball:present"]')).toHaveCount(0);
});

for (const size of ['390x844', '320x568']) test(`each running season shows its ball inside its button, left of the name, at ${size} (#3137)`, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1600 });
  const frame = await openCase(page, 'wardrobe-season-new-year', { query: `&verify=off&viewport=${size}` });
  const row = frame.locator('#inv-subcats .chip');
  await expect(row).toHaveCount(2);
  const measured = await row.evaluateAll(chips => chips.map(chip => {
    const art = chip.querySelector<HTMLImageElement>('img.cat-art')!, name = document.createRange();
    name.selectNodeContents(chip.lastChild!);
    const a = art.getBoundingClientRect(), c = chip.getBoundingClientRect(), n = name.getBoundingClientRect();
    return { src: art.src, square: Math.abs(a.width - a.height) < .5, inside: a.top >= c.top && a.bottom <= c.bottom && a.left >= c.left, clear: a.right <= n.left };
  }));
  for (const m of measured) expect(m).toMatchObject({ square: true, inside: true, clear: true });
  expect(measured[0].src).not.toBe(measured[1].src);
  // The category button shows the ball of the first season in the row.
  expect(await frame.locator('#inv-cats [data-chip="seasons"] img.cat-art').getAttribute('src')).toBe(measured[0].src);
});
