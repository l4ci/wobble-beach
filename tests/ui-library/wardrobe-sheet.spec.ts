import { expect, test, type Page } from '@playwright/test';

// The wardrobe sheet (portrait) and side panel (landscape) in the new look (#1122): geometry, no dim, ribbon, X, gold, the 180px grid.
async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/tools/ui-library/frame.html?case=wardrobe-sheet&verify=off');
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
}
const box = (page: Page, selector: string) => page.locator(selector).first().evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; });

test('portrait: a bottom sheet with sand fill, ribbon, X and gold; the scene is not dimmed', async ({ page }) => {
  await open(page, 390, 844);
  const sheet = await box(page, '.cardwrap');
  expect(sheet.w).toBe(390);
  expect(Math.round(sheet.bottom)).toBe(844);
  expect(sheet.h / 844).toBeCloseTo(0.52, 1);
  expect(await page.locator('#menu').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('.cardwrap').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator('.cardwrap > .ptitle')).toBeVisible();
  await expect(page.locator('#inv-back.pclose')).toBeVisible();
  const ribbon = await box(page, '.cardwrap > .ptitle'), gold = await box(page, '#m-inventory > .ov-head > .gold-chip');
  // #1238: below 560px the header row ("Rarity ?" beside the gold) has no room beside the ribbon and becomes the card's first line.
  expect(gold.y >= ribbon.bottom - 1 || gold.right <= ribbon.x, 'gold is beside or below the ribbon').toBe(true);
  expect(gold.h, 'gold is small').toBeLessThanOrEqual(32);
});

test('landscape: a side panel on the right that leaves room for its ribbon', async ({ page }) => {
  await open(page, 844, 390);
  const panel = await box(page, '.cardwrap');
  expect(Math.round(panel.right)).toBe(844);
  expect(panel.w / 844).toBeCloseTo(0.43, 1);
  const ribbon = await box(page, '.cardwrap > .ptitle');
  expect(ribbon.y, 'the ribbon is not cut off at the top').toBeGreaterThanOrEqual(0);
  expect((await box(page, '#inv-back')).y).toBeGreaterThanOrEqual(0);
});

test('the item grid keeps 180px at 390px height; below that the sheet scrolls instead', async ({ page }) => {
  await open(page, 844, 390);
  expect((await box(page, '#inv-grid')).h).toBeGreaterThanOrEqual(180);
  await page.locator('#inv-grid .inv-main[data-part="cap"]').click();   // opens the variant row: the footer grows
  await expect(page.locator('#inv-vbar')).toBeVisible();
  const grid = (await box(page, '#inv-grid')).h;
  expect(grid).toBeGreaterThanOrEqual(180);
  const card = await page.locator('#m-inventory').evaluate(el => ({ scrolls: el.scrollHeight > el.clientHeight, client: el.clientHeight }));
  expect(card.client).toBeGreaterThan(0);
  // The footer stays reachable at the panel's bottom edge, whether the card scrolls or not.
  expect((await box(page, '.inv-foot')).bottom).toBeLessThanOrEqual(390);
});

test('the grid height does not change with the category', async ({ page }) => {
  await open(page, 390, 844);
  const heights = new Set<number>();
  for (const cat of ['head-top', 'color', 'ball', 'hair', 'body']) {
    await page.locator(`#inv-cats [data-chip="${cat}"]`).click();
    heights.add(Math.round((await box(page, '#inv-grid')).h));
  }
  expect([...heights]).toHaveLength(1);
});

test('freckles use the canonical thumbnail in the wardrobe sheet', async ({ page }, info) => {
  await open(page, 390, 844);
  await page.locator('#inv-cats [data-chip="eye-line"]').click();
  const thumb = page.locator('canvas[data-thumb="freckles"]');
  await expect(thumb).toBeVisible();
  expect(await thumb.evaluate(async element => {
    const canvas = element as HTMLCanvasElement;
    const thumbModule = '/src/render/skins/thumbnail.ts', colorsModule = '/src/data/colors.ts';
    const [{ drawItemThumb }, { PALETTES }] = await Promise.all([import(thumbModule), import(colorsModule)]);
    const expected = document.createElement('canvas'); expected.width = canvas.width; expected.height = canvas.height;
    drawItemThumb(expected.getContext('2d'), expected.width, 'freckles', PALETTES.Orange);
    return canvas.toDataURL() === expected.toDataURL();
  })).toBe(true);
  await thumb.screenshot({ path: info.outputPath('freckles-wardrobe.png') });
});

test('320px wide: nothing overflows sideways and the gold does not meet the ribbon', async ({ page }) => {
  await open(page, 320, 568);
  const card = await page.locator('#m-inventory').evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(card.sw).toBeLessThanOrEqual(card.cw);
  expect(await page.locator('#inv-grid').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const ribbon = await box(page, '.cardwrap > .ptitle'), gold = await box(page, '#m-inventory > .ov-head > .gold-chip');
  expect(gold.y >= ribbon.bottom - 1 || gold.right <= ribbon.x, 'gold is beside or below the ribbon').toBe(true);
  expect((await box(page, '#inv-grid')).h).toBeGreaterThanOrEqual(180);
  for (const tile of await page.locator('#inv-grid .inv-tile').all()) {
    const b = await tile.evaluate(el => { const r = el.getBoundingClientRect(), g = el.closest('#inv-grid')!.getBoundingClientRect(); return r.left >= g.left - 1 && r.right <= g.right + 1; });
    expect(b).toBe(true);
  }
});
