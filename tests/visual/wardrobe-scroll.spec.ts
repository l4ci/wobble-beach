import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { expect, test, type Locator, type Page } from '../support/test';
import { PRESETS, unlockedWardrobe } from './presets';

test.use({ viewport: { width: 390, height: 600 } });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerInventory) });
  await page.goto('/dist/index.html');
  await settleHome(page);
  await page.locator('#m-inv1').tap();
  await page.evaluate(() => document.fonts.ready);
});

/** Real browser input: DOM-dispatched touch events cannot trigger native scrolling. */
async function drag(page: Page, target: Locator, dx: number, dy: number): Promise<void> {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  // The contents of a button take no pointer events (#3088): over its drawing or name the finger meets the button itself.
  expect(await target.evaluate((el, { x, y }) => { const hit = document.elementFromPoint(x, y); return !!hit && (el.contains(hit) || hit === el.closest('button')); }, { x, y }),
    'drag starts on the requested surface').toBe(true);
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 10; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * step / 10, y: y + dy * step / 10 }] });
      await page.waitForTimeout(20);   // gesture pacing between touch moves, not a wait for a state
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await session.detach(); }
}

async function selection(page: Page) {
  return page.evaluate(() => ({
    saved: localStorage.getItem('bv.identities'),
    picked: document.querySelector('.inv-tile.picked .inv-main')?.getAttribute('data-part') ?? null,
    // #3262: without a pick the bar holds only the filter and the disabled button, so its strip and name line do not exist.
    preview: document.querySelector('#inv-foot')!.classList.contains('idle'),
    previewName: document.querySelector('#inv-buy-name')?.textContent,
    variants: document.querySelector('#inv-vbar')?.hasAttribute('hidden') ?? true,
    variant: document.querySelector('#inv-vbar .inv-sw.on')?.getAttribute('data-id') ?? null,
    category: [...document.querySelectorAll('#inv-cats .chip.on, #inv-subcats .chip.on')].map(chip => chip.getAttribute('data-chip')).join('>'),
  }));
}

for (const surface of ['canvas', 'b', '.inv-dot']) {
  test(`dragging a tile ${surface} scrolls without selecting or dismissing @mobile`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright only exposes native touch-move input through Chromium CDP.');
    await page.locator('[data-chip="head-top"]').tap();
    const before = await selection(page);
    await drag(page, page.locator('.inv-tile:has([data-part="cap"])').locator(surface).first(), 0, -90);
    await expect.poll(() => page.locator('#inv-grid').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await selection(page)).toEqual(before);
    await expect(page.locator('#m-inventory')).toBeVisible();
  });
}

test('colour, variant and category drags scroll without picking @mobile', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright only exposes native touch-move input through Chromium CDP.');
  // The 31 colour tiles never fit; a short phone (the sheet still holds the 180px grid at 520px) keeps the grid scrolling.
  await page.setViewportSize({ width: 390, height: 520 });
  const grid = page.locator('#inv-grid');
  await expect.poll(() => grid.evaluate(el => el.scrollHeight > el.clientHeight), { message: 'the swatch fixture must overflow' }).toBe(true);
  let before = await selection(page);
  await drag(page, page.locator('#inv-grid .inv-main').nth(1), 0, -90);
  await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await selection(page)).toEqual(before);
  // Hair has enough variants to overflow; the cap's five swatches fit this phone.
  await page.locator('[data-chip="hair"]').tap();
  await page.locator('.inv-main[data-part="shorthair"]').tap();
  before = await selection(page);
  // The colour strip is one line that scrolls sideways (#1556): a drag on it scrolls it, picks nothing and keeps the category.
  const strip = page.locator('#inv-vbar');
  await expect.poll(() => strip.evaluate(el => el.scrollWidth > el.clientWidth), { message: 'the hair strip must overflow' }).toBe(true);
  await strip.evaluate(el => { el.scrollLeft = 0; });
  await drag(page, page.locator('#inv-vbar .inv-sw').nth(1), -120, 0);
  await expect.poll(() => strip.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await expect(page.locator('#inv-cats [data-chip="hair"]')).toHaveAttribute('aria-selected', 'true');
  expect(await selection(page)).toEqual(before);
  const catsStart = await page.locator('#inv-cats').evaluate(el => el.scrollLeft);   // the one upright row scrolls (#2934)
  await drag(page, page.locator('[data-chip="hair"]'), -120, 0);
  await expect.poll(() => page.locator('#inv-cats').evaluate(el => el.scrollLeft)).toBeGreaterThan(catsStart);
  expect(await selection(page)).toEqual(before);
  await expect(page.locator('#m-inventory')).toBeVisible();
});

test('touch policy and native taps preserve selection in both engines @mobile', async ({ page }) => {
  await page.locator('[data-chip="head-top"]').tap();
  await expect(page.locator('.inv-main[data-part="cap"] canvas')).toHaveCSS('touch-action', 'auto');
  await expect(page.locator('#inv-grid')).toHaveCSS('touch-action', 'pan-y');
  await expect(page.locator('#inv-cats')).toHaveCSS('touch-action', 'pan-x');
  await expect(page.locator('#inv-subcats')).toHaveCSS('touch-action', 'pan-x');
  await expect(page.locator('#c')).toHaveCSS('touch-action', 'none');
  await page.locator('.inv-main[data-part="cap"]').tap();
  await expect(page.locator('#inv-vbar')).toBeVisible();
  await page.locator('#inv-vbar [data-id="cap:gelb"]').tap();
  await expect(page.locator('#inv-vbar [data-id="cap:gelb"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-chip="color"]').tap();
  await page.locator('.inv-main[data-part="Rot"]').tap();
  await page.locator('#inv-buy').tap();   // selecting only previews; Equip wears it (#1237)
  await expect(page.locator('.inv-main[data-part="Rot"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#m-inventory')).toBeVisible();
});
