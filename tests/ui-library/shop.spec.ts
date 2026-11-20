import { expect, test, type Page } from '@playwright/test';

// Shop in the new look (#1121): the chip row, select-then-buy footer and the grid at phone widths.
async function open(page: Page, id: string, viewport = '1280x800') {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=off&viewport=${viewport}`);
  expect(new URL(page.url()).searchParams.get('case'), `case ${id} exists`).toBe(id);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}

test('the category chips are one scrolling row that the arrow keys, Home and End operate', async ({ page }) => {
  const frame = await open(page, 'shop-featured-in-season', '390x844');
  const row = frame.locator('#shop-cats');
  await expect(row).toHaveAttribute('role', 'tablist');
  await expect(row).toHaveCSS('flex-wrap', 'nowrap');
  expect(await row.evaluate(el => el.scrollWidth > el.clientWidth), 'ten chips scroll on a phone').toBe(true);
  await frame.locator('#shop-cats [data-chip="featured"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(frame.locator('#shop-cats [data-chip="seasonal"]')).toBeFocused();   // December: Seasonal follows Featured (#1236)
  await page.keyboard.press('ArrowRight');
  await expect(frame.locator('#shop-cats [data-chip="color"]')).toBeFocused();
  await expect(frame.locator('#shop-cats [data-chip="color"]')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  const last = frame.locator('#shop-cats [data-chip="body"]');
  await expect(last).toBeFocused();
  expect(await row.evaluate(el => el.scrollLeft), 'the focused last chip is scrolled into view').toBeGreaterThan(0);
  await expect(frame.locator('#shop-grid .shopitem').first()).toBeVisible();
  await page.keyboard.press('Home');
  await expect(frame.locator('#shop-cats [data-chip="featured"]')).toBeFocused();
  // Only the active chip is in the Tab cycle.
  await expect(frame.locator('#shop-cats [data-chip][tabindex="0"]')).toHaveCount(1);
});

test('a tile selects, the footer shows item, price and Kaufen, and the tile has no buy button', async ({ page }) => {
  const frame = await open(page, 'shop-cat-head-top');
  await expect(frame.locator('#shop-foot')).toBeHidden();
  await expect(frame.locator('#shop-grid [data-buy]')).toHaveCount(0);
  const tile = frame.locator('#shop-grid .shopitem').first();
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(frame.locator('#shop-foot')).toBeVisible();
  await expect(frame.locator('#shop-buy')).toBeEnabled();
  await tile.click();
  await expect(frame.locator('#shop-foot')).toBeHidden();
});

test('a too expensive item stays selectable: warning price and a disabled button with the missing amount', async ({ page }) => {
  const frame = await open(page, 'shop-too-expensive');
  await expect(frame.locator('#shop-foot .shop-price')).toHaveClass(/\bshort\b/);
  await expect(frame.locator('#shop-foot .shop-price')).toHaveCSS('color', 'rgb(168, 38, 21)');
  await expect(frame.locator('#shop-buy')).toBeDisabled();
  await expect(frame.locator('#shop-buy')).toContainText(/\d/);
});

test('the grid shows three columns at 390px and none of the widths breaks the layout', async ({ page }) => {
  for (const [viewport, columns] of [['390x844', 3], ['320x568', 2]] as const) {
    const frame = await open(page, 'shop-cat-head-top', viewport);
    const facts = await frame.locator('#shop-grid').evaluate(grid => {
      const tops = [...grid.querySelectorAll('.shopitem')].map(t => Math.round(t.getBoundingClientRect().top));
      const card = grid.closest('.cv')!;
      return { columns: tops.filter(t => t === tops[0]).length, overflow: card.scrollWidth - card.clientWidth };
    });
    expect(facts.columns, viewport).toBe(columns);
    expect(facts.overflow, `${viewport}: no sideways scroll`).toBeLessThanOrEqual(1);
  }
});

test('everything bought: no chips, one empty state', async ({ page }) => {
  const frame = await open(page, 'shop-empty');
  await expect(frame.locator('#shop-cats')).toBeHidden();
  await expect(frame.locator('#shop-grid .shop-empty')).toHaveText('Alles gekauft');
});

test('rarity icons retain their border when selected and gold help explains all four prices', async ({ page }) => {
  const frame = await open(page, 'shop-cat-head-top');
  const tile = frame.locator('#shop-grid .shopitem[data-part="cap"]');
  await expect(tile.locator('[role="img"][aria-label="Kiesel"]')).toHaveCount(1);
  await expect(tile).toHaveCSS('border-top-color', 'rgb(94, 107, 135)');
  const help = frame.getByRole('button', { name: 'Seltenheiten erklären' });
  await help.evaluate(el => { el.setAttribute('data-persistent', 'true'); });
  await tile.click();
  await expect(tile).toHaveCSS('border-top-color', 'rgb(94, 107, 135)');
  await expect(help).toHaveAttribute('data-persistent', 'true');
  await frame.getByRole('button', { name: 'Seltenheiten erklären' }).click();
  const tip = frame.getByRole('tooltip');
  for (const [name, price] of [['Kiesel', 60], ['Muschel', 110], ['Seestern', 200], ['Perle', 400]]) {
    await expect(tip.locator('.rarity-help-row').filter({ hasText: String(name) })).toContainText(`${price} Gold`);
  }
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('colour choices change the displayed tier in the shop and the owned wardrobe', async ({ page }) => {
  let frame = await open(page, 'shop-cat-head-top');
  await frame.locator('#shop-grid .shopitem[data-part="cap"]').click();
  await expect(frame.locator('#shop-foot [data-id="cap:lila"]')).toHaveAccessibleName(/Muschel, 110 Gold/);
  await frame.locator('#shop-foot [data-id="cap:lila"]').click();
  await expect(frame.locator('#shop-grid [data-part="cap"]')).toHaveAttribute('data-rarity', 'shell');
  await expect(frame.locator('#shop-foot .shop-price')).toContainText('110 Gold');
  await expect(frame.locator('#shop-foot .rarity-pill')).toHaveAccessibleName('Muschel');
  await expect(frame.locator('#shop-status')).toContainText('Muschel, 110 Gold');
  frame = await open(page, 'wardrobe-owned');
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).toHaveAttribute('data-rarity', 'pebble');
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:lila"]').click();
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).toHaveAttribute('data-rarity', 'shell');
  await expect(frame.locator('.inv-tile:has([data-part="cap"]) [role="img"]')).toHaveAccessibleName('Muschel');
  await frame.locator('#inv-no').click();
  await expect(frame.locator('.inv-tile:has([data-part="cap"])')).toHaveAttribute('data-rarity', 'pebble');
});

test('all four tier icons and prices are executable catalogue states', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=shop-rarity-help&viewport=390x844');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('#expectations [data-status="fail"]')).toHaveCount(0);
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(page.locator('#expectations [data-status="pass"]')).toHaveCount(6);
  await expect(frame.getByRole('tooltip')).toBeVisible();
  await expect(frame.locator('.rarity-help-row')).toHaveCount(4);
});

test('free items, level rewards and Gold have no tier, and the tier labels translate', async ({ page }) => {
  let frame = await open(page, 'wardrobe-owned');
  await frame.locator('#inv-cats [data-chip="color"]').click();
  for (const name of ['Rot', 'Gold']) {
    await expect(frame.locator(`.inv-tile:has([data-part="${name}"]) .rarity-pill`)).toHaveCount(0);
  }
  await frame.locator('#inv-cats [data-chip="head-top"]').click();
  await frame.locator('#inv-grid [data-part="cap"]').click();
  await frame.locator('#inv-vbar [data-id="cap:gold"]').click();
  await expect(frame.locator('.inv-tile:has([data-part="cap"]) .rarity-pill')).toHaveCount(0);
  await page.goto('/tools/ui-library/index.html?case=shop-cat-head-top&verify=off&locale=en');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('#shop-grid [data-part="cap"] .rarity-pill')).toHaveAccessibleName('Pebble');
  await expect(frame.getByRole('button', { name: 'Explain rarities' })).toBeVisible();
});
