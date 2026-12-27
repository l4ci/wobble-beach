import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS, unlockedWardrobe } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';
import { editProfiles } from './seed-save';

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    for (const [width, height] of [[1280, 800], [1024, 768], [1024, 1366], [393, 851], [320, 568], [844, 390]] as const) {
      test(`wardrobe layout ${width}x${height} @desktop`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerGold), clock: new Date('2026-12-01T12:00:00Z') });
        await page.goto('/dist/index.html');
        await settleHome(page);
        await page.click('#m-inv1');
        const upright = height > width, phone = width < 600 || height < 600, ribboned = !upright && width >= 1000;   // a narrower side panel has no ribbon (#2934)
        const layout = await page.evaluate(() => {
          const box = (e: Element) => e.getBoundingClientRect();
          const cats = [...document.querySelectorAll('#inv-cats .chip')];
          const ribbon = box(document.querySelector('.cardwrap > .ptitle')!), card = box(document.querySelector('#cardwrap')!);
          const gold = box(document.querySelector('#m-inventory > .ov-head > .gold-chip')!), grid = box(document.querySelector('#inv-grid')!);
          const strip = document.querySelector('#inv-cats')!, edge = box(strip);
          return { rows: new Set(cats.map(c => Math.round(box(c).top))).size, columns: new Set(cats.map(c => Math.round(box(c).left))).size, count: cats.length,
            subCount: document.querySelectorAll('#inv-subcats .chip').length, beside: box(document.querySelector('#inv-grid')!).left >= edge.right - 0.5,
            scrollsAcross: strip.scrollWidth > strip.clientWidth, scrollsDown: strip.scrollHeight > strip.clientHeight + 1,
            catsCut: cats.some(c => box(c).left < edge.left - 0.5 || box(c).right > edge.right + 0.5 || box(c).top < edge.top - 0.5 || box(c).bottom > edge.bottom + 0.5),
            ribbonTop: ribbon.top, ribbonX: ribbon.left, ribbonRight: ribbon.right, cardLeft: card.left, cardRight: card.right, cardTop: card.top,
            goldLeft: gold.left, goldRight: gold.right, gridHeight: grid.height,
            overflowX: document.querySelector('#m-inventory')!.scrollWidth > document.querySelector('#m-inventory')!.clientWidth };
        });
        // #2934: one list holds all twelve categories (winter runs, so Seasons is one of them): a row when upright, else a column beside the items.
        // A phone scrolls it, a larger screen shows them all.
        expect(layout.count).toBe(12);
        expect([layout.rows, layout.columns]).toEqual(upright ? [1, 12] : [12, 1]);
        expect(layout.beside).toBe(!upright);
        expect([layout.scrollsAcross, layout.scrollsDown], 'only a phone scrolls the list').toEqual([phone && upright, phone && !upright]);
        expect(layout.catsCut, 'no button is cut where all fit').toBe(phone);
        expect(layout.subCount, 'one season needs no row of its own').toBe(0);
        // The ribbon on the panel edge, the gold small beside it.
        await expect(page.locator('#inv-cats [data-chip="sets"]')).toHaveCount(1);
        await expect(page.locator('#m-title')).toHaveText(locale === 'de-DE' ? 'Umkleide' : 'Wardrobe');
        await expect(page.locator('#m-title')).toBeVisible({ visible: ribboned });   // upright the arrow stands in its place
        if (ribboned) {
          expect(layout.ribbonTop).toBeGreaterThanOrEqual(0);
          expect(layout.ribbonX).toBeGreaterThanOrEqual(layout.cardLeft);
          expect(layout.ribbonRight).toBeLessThanOrEqual(layout.cardRight + 1);
        }
        expect(layout.overflowX).toBe(false);
        await expect(page.locator('#inv-gold')).toHaveText('130');
        await expect(page.locator('#inv-gold')).toHaveCount(1);
        // #2607: the balance is on the sheet's edge, left of the ribbon where one shows.
        expect(layout.goldLeft).toBeGreaterThanOrEqual(layout.cardLeft);
        expect(layout.goldRight).toBeLessThanOrEqual(layout.cardRight);
        if (ribboned) expect(layout.goldRight).toBeLessThanOrEqual(layout.ribbonX);
        expect(layout.gridHeight).toBeGreaterThanOrEqual(upright ? 136 : 180);
        await expect(page.getByText(/Saved instantly|Wird sofort gespeichert/)).toHaveCount(0);
        for (const category of await page.locator('#inv-cats .chip').all()) {
          await category.click();
          await expect(category).toHaveClass(/on/);
        }
        const back = page.locator('#inv-back');
        await expect(back).toBeInViewport({ ratio: 1 });
        await page.click('#inv-back');
        await expect(page.locator('#m-playbig')).toBeVisible();
        await page.click('#m-inv1');
        const active = await page.locator('#inv-cats .chip.on').evaluateAll(chips => chips.map(e => {
          const a = e.getBoundingClientRect(), row = e.parentElement!.getBoundingClientRect();
          return a.left >= row.left && a.right <= row.right && a.top >= row.top && a.bottom <= row.bottom;
        }));
        expect(active, 'reopening reveals the selected category').toEqual([true]);
      });
    }
  });
}

// Measure the actual cape pixels on the scene canvas, not an assumed camera offset.
// Its complete painted bounds must fit in the free scene, including the hem below the belly.
async function itemBounds(page: Page, color = [214, 47, 63]) {
  return page.evaluate(([r, g, b]) => {
    const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1;
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      if (data[i] === r && data[i + 1] === g && data[i + 2] === b) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    const dpr = canvas.width / innerWidth;
    const panel = document.querySelector('#cardwrap')!.getBoundingClientRect();
    const edge = document.querySelector(innerHeight > innerWidth ? '#inv-pull' : '.cardwrap > .ptitle')!.getBoundingClientRect();
    return { x0: x0 / dpr, x1: x1 / dpr, y0: y0 / dpr, y1: y1 / dpr,
      panelX: panel.left, panelY: panel.top, ribbonTop: edge.top,
      width: innerWidth, height: innerHeight };
  }, color);
}

for (const [width, height] of [[1280, 800], [393, 851], [320, 568], [844, 390]]) {
  test(`Body preview stays clear through purchase and rotation ${width}x${height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const preset = editProfiles(unlockedWardrobe(PRESETS.playerGold), p => ({
      ...p, skin: { ...(p.skin as object), parts: [] }, stats: { ...(p.stats as object), gold: 1000, goldEarned: 1000 },
    }));
    await seedPage(page, { preset, clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1');
    await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
    await page.evaluate(() => window.__tick(5));
    await page.addStyleTag({ content: '*, *::before, *::after { animation:none !important; transition:none !important; }' });
    await page.click('#m-inv1');
    await page.evaluate(() => window.__tick(25));
    await page.click('[data-chip="body"]');
    await page.evaluate(() => window.__tick(25));
    await page.click('.inv-main[data-part="herocape"]');
    await page.evaluate(() => window.__tick(2));
    const assertClear = async () => {
      let b = await itemBounds(page);
      // Resize clears the canvas; await a painted frame and measure that same frame.
      await expect.poll(async () => {
        await page.evaluate(() => window.__tick(1));
        b = await itemBounds(page);
        return b.x1 - b.x0;
      }, { message: 'cape is painted at useful size' }).toBeGreaterThan(40);
      expect(b.x0).toBeGreaterThan(0);
      expect(b.y0).toBeGreaterThan(0);
      // The arrow sits on the sheet's top edge, so an upright figure must clear the arrow, not only the sheet.
      expect(b.y1).toBeLessThan(b.height > b.width ? b.ribbonTop : b.height - 16);
      expect(b.x1).toBeLessThan(b.height > b.width ? b.width - 8 : b.panelX - 8);
      await expect(page.locator('#inv-back')).toBeInViewport({ ratio: 1 });
      return b;
    };
    const preview = await assertClear();
    await page.screenshot({ path: info.outputPath('body-preview.png') });
    const savedParts = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts);
    expect(await savedParts()).not.toContain('herocape');
    const price = Number((await page.locator('#inv-buy-price').innerText()).match(/\d+/)![0]);
    await page.click('#inv-buy');
    await page.evaluate(() => window.__tick(2));
    await expect.poll(savedParts).toContain('herocape');
    await expect(page.locator('#inv-gold')).toHaveText(String(1000 - price));
    const bought = await assertClear();
    expect(Math.abs(bought.y1 - preview.y1), 'buy must preserve category framing').toBeLessThan(5);
    await page.setViewportSize({ width: height, height: width });
    await page.evaluate(() => { dispatchEvent(new Event('resize')); window.__tick(25); });
    const rotated = await assertClear();
    const thumbnailFits = await page.locator('#inv-grid canvas').evaluateAll(canvases => canvases.every(canvas => {
      const c = canvas.getBoundingClientRect(), tile = canvas.closest('.inv-tile')!.getBoundingClientRect();
      return c.left >= tile.left && c.right <= tile.right;
    }));
    expect(thumbnailFits, 'item thumbnails stay inside their tiles after rotation').toBe(true);
    await page.click('[data-chip="head-top"]');
    await page.evaluate(() => window.__tick(25));
    const head = await itemBounds(page);
    expect(Math.abs(head.y0 - rotated.y0), 'categories retain full-scene framing').toBeLessThan(8);
    expect(Math.abs(head.y1 - rotated.y1)).toBeLessThan(8);
    await page.click('[data-chip="body"]');
    await page.evaluate(() => window.__tick(25));
    await assertClear();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__tick(25));
    await expect(page.locator('#m-inventory')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
  });
}

for (const [width, height] of [[1280, 800], [393, 851], [320, 568], [844, 390]]) {
  test(`tall headwear stays in the free scene ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerHats), clock: 'deterministic' });
    await page.goto('/dist/index.html?wbdebug=1');
    await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
    await page.evaluate(() => window.__tick(5));
    await settleHome(page);
    await page.click('#m-inv1');
    await page.evaluate(() => window.__tick(25));
    const hat = await itemBounds(page, [91, 63, 208]);
    expect(hat.x1 - hat.x0).toBeGreaterThan(30);
    // #1122: the title is the panel's ribbon, upright the arrow (#2934) stands there; the hat has to stay on screen and clear both. A narrow side panel has neither.
    await expect(page.locator(height > width ? '#inv-pull' : width >= 1000 ? '#m-title' : '#inv-back')).toBeVisible();
    expect(hat.y0).toBeGreaterThan(0);
    expect(hat.y1).toBeLessThan(hat.height > hat.width ? hat.ribbonTop : hat.height);
    if (hat.height <= hat.width) expect(hat.x1).toBeLessThan(hat.panelX - 8);
  });
}
