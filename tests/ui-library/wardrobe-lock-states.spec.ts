import { expect, test, type Locator } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

/** What reaches the screen: the opacity of the element times that of every ancestor. */
const shownOpacity = (all: Locator) => all.evaluateAll(els => els.map(el => {
  let value = 1;
  for (let node: Element | null = el; node; node = node.parentElement) value *= Number(getComputedStyle(node).opacity);
  return value;
}));

for (const state of ['lock-owned', 'lock-buyable', 'lock-short', 'lock-level', 'lock-season', 'lock-selected', 'lock-focus', 'lock-swatches']) {
  test(`wardrobe lock states verify ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'wardrobe-lock-states', state);
  });
}

test('pictures and colour circles that are not owned keep their full colour', async ({ page }) => {
  await openCase(page, 'wardrobe-lock-states', { frame: true, query: 'verify=off' });
  const pictures = page.locator('.inv-tile.locked .inv-main :is(canvas, img, .inv-color)');
  await expect(pictures).toHaveCount(20);
  expect(new Set(await shownOpacity(pictures))).toEqual(new Set([1]));
  const circles = page.locator('.inv-sw.dim');
  await expect(circles).toHaveCount(4);
  expect(new Set(await shownOpacity(circles))).toEqual(new Set([1]));
});

test('shape, not colour alone, tells owned, for sale and not for sale apart', async ({ page }) => {
  await openCase(page, 'wardrobe-lock-states', { frame: true, query: 'verify=off' });
  const column = (state: string) => page.locator(`[data-lock-state="${state}"]`).first();
  await expect(column('owned').locator('.inv-tile')).toHaveCSS('border-top-style', 'solid');
  await expect(column('owned').locator('.inv-lock')).toHaveCount(0);
  for (const state of ['buyable', 'short', 'level', 'season']) {
    await expect(column(state).locator('.inv-tile')).toHaveCSS('border-top-style', 'dashed');
    const line = column(state).locator('.inv-lock');
    // For sale: a tag with an ink edge (#3078). It has no lower edge, since the tile is what a player taps.
    await expect(line).toHaveCSS('border-top-width', state === 'buyable' ? '2px' : '0px');
    await expect(line).toHaveCSS('box-shadow', 'none');
  }
  await expect(column('season').locator('.inv-lock svg')).toHaveAccessibleName('gesperrt, Winter');
});

test('a locked colour circle stays clear of its price, in an unchanged tap target', async ({ page }) => {
  await openCase(page, 'wardrobe-lock-states', { frame: true, query: 'verify=off' });
  const sizes = await page.locator('.item-bar-strip .vsw').evaluateAll(all => all.map(swatch => {
    const button = swatch.querySelector<HTMLElement>('.inv-sw')!, circle = getComputedStyle(button, '::after'), box = button.getBoundingClientRect();
    const price = swatch.querySelector('small'), scale = box.height / button.offsetHeight;   // the card scales with the viewport
    return { target: `${box.width}x${box.height}`, gap: price ? price.getBoundingClientRect().top - (box.bottom - parseFloat(circle.bottom) * scale) : 0 };
  }));
  expect(new Set(sizes.map(size => size.target)).size).toBe(1);
  for (const { gap } of sizes) expect(gap).toBeGreaterThanOrEqual(0);
});
