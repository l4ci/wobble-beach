import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    for (const [width, height, mobile, rows] of [[1280, 800, false, 9], [1024, 768, false, 9], [1024, 1366, false, 1], [393, 851, true, 1], [320, 568, true, 1], [844, 390, true, 1]] as const) {
      test(`wardrobe layout ${width}x${height} @desktop`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript(preset => {
          for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
        }, PRESETS.playerGold);
        await page.goto('/dist/index.html');
        await page.click('#m-inv1');
        const layout = await page.evaluate(() => {
          const box = (e: Element) => e.getBoundingClientRect();
          const cats = [...document.querySelectorAll('.inv-cat')];
          const sky = document.querySelector('#inv-title')!;
          const title = box(getComputedStyle(sky).display === 'none' ? document.querySelector('#m-title')! : sky);
          const card = box(document.querySelector('#cardwrap')!);
          return { rows: new Set(cats.map(c => Math.round(box(c).top))).size,
            count: cats.length, titleOutside: title.right <= card.left || title.bottom <= card.top,
            titleTop: title.top, titleBottom: title.bottom,
            goldTop: box(document.querySelector('#inv-gold')!).top, goldRight: box(document.querySelector('#inv-gold')!).right,
            bodyTop: box(document.querySelector('.inv-body')!).top,
            bodyBottom: box(document.querySelector('.inv-body')!).bottom };
        });
        console.log(`category rows ${locale} ${width}x${height}: ${layout.rows}; categories: ${layout.count}`);
        expect(layout.rows).toBe(rows);
        expect(layout.count).toBe(9);
        await expect(page.locator(mobile ? '#inv-title' : '#m-title')).toHaveText(locale === 'de-DE' ? 'Umkleide' : 'Wardrobe');
        expect(layout.titleOutside).toBe(mobile);
        expect(layout.titleTop).toBeGreaterThanOrEqual(0);
        expect(layout.titleBottom).toBeLessThan(height);
        await expect(page.locator('#inv-gold')).toHaveText('130');
        // #671: the balance is shown once, top right, in every layout.
        expect(layout.goldTop).toBeLessThanOrEqual(layout.bodyTop);
        if (width > height) expect(layout.goldRight).toBeLessThanOrEqual(width * 0.57 + 1); // beside the side panel
        else expect(layout.goldRight).toBeGreaterThan(width - 40);
        await expect(page.locator('#inv-gold')).toHaveCount(1);
        await expect(page.getByText(/Saved instantly|Wird sofort gespeichert/)).toHaveCount(0);
        for (const category of await page.locator('.inv-cat').all()) {
          await category.click();
          await expect(category).toHaveClass(/on/);
        }
        const back = page.locator('#inv-back');
        await expect(back).toBeInViewport({ ratio: 1 });
        await page.click('#inv-back');
        await expect(page.locator('#inv-title')).toBeHidden();
        await expect(page.locator('#m-playbig')).toBeVisible();
        await page.click('#m-inv1');
        const active = await page.locator('.inv-cat.on').evaluate(e => {
          const a = e.getBoundingClientRect(), row = e.parentElement!.getBoundingClientRect();
          return a.left >= row.left && a.right <= row.right;
        });
        expect(active, 'reopening reveals the default category').toBe(true);
      });
    }
  });
}

// Measure the actual cape pixels on the scene canvas, not an assumed camera offset.
// Its complete painted bounds must fit in the free scene, including the hem below the belly.
async function itemBounds(page: Page, color = [110, 36, 73]) {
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
    const title = document.querySelector('#inv-title')!.getBoundingClientRect();
    return { x0: x0 / dpr, x1: x1 / dpr, y0: y0 / dpr, y1: y1 / dpr,
      panelX: panel.left, panelY: panel.top, titleBottom: title.bottom,
      width: innerWidth, height: innerHeight };
  }, color);
}

for (const [width, height] of [[1280, 800], [393, 851], [320, 568], [844, 390]]) {
  test(`Body preview stays clear through purchase and rotation ${width}x${height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(preset => {
      for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
      const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
      profiles[0].stats.gold = 1000; profiles[0].stats.goldEarned = 1000;
      profiles[0].skin.parts = [];
      localStorage.setItem('bv.profiles', JSON.stringify(profiles));
    }, PRESETS.playerGold);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await page.goto('/dist/index.html?wbdebug=1');
    await expect.poll(() => page.evaluate(() => !!window.__wbDebug)).toBe(true);
    await page.evaluate(() => window.__tick(5));
    await page.addStyleTag({ content: '*, *::before, *::after { animation:none !important; transition:none !important; }' });
    await page.click('#m-inv1');
    await page.evaluate(() => window.__tick(25));
    await page.click('[data-cat="body"]');
    await page.evaluate(() => window.__tick(25));
    await page.click('.inv-main[data-part="vampirecape"]');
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
      expect(b.y0).toBeGreaterThan(b.titleBottom);
      expect(b.y1).toBeLessThan(b.height > b.width ? b.panelY - 8 : b.height - 16);
      expect(b.x1).toBeLessThan(b.height > b.width ? b.width - 8 : b.panelX - 8);
      await expect(page.locator('#inv-back')).toBeInViewport({ ratio: 1 });
      return b;
    };
    const preview = await assertClear();
    await page.screenshot({ path: info.outputPath('body-preview.png') });
    const savedParts = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? localStorage.getItem('bv.profiles')!)[0].skin.parts);
    expect(await savedParts()).not.toContain('vampirecape');
    const price = Number((await page.locator('#inv-buy-price').innerText()).match(/\d+/)![0]);
    await page.click('#inv-buy');
    await page.evaluate(() => window.__tick(2));
    await expect.poll(savedParts).toContain('vampirecape');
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
    await page.click('[data-cat="head-top"]');
    await page.evaluate(() => window.__tick(25));
    const head = await itemBounds(page);
    expect(Math.abs(head.y0 - rotated.y0), 'categories retain full-scene framing').toBeLessThan(8);
    expect(Math.abs(head.y1 - rotated.y1)).toBeLessThan(8);
    await page.click('[data-cat="body"]');
    await page.evaluate(() => window.__tick(25));
    await assertClear();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__tick(25));
    await expect(page.locator('#inv-title')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
  });
}

for (const [width, height] of [[1280, 800], [393, 851], [320, 568], [844, 390]]) {
  test(`sky title clears tall headwear ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(preset => {
      for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
    }, PRESETS.playerHats);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await page.goto('/dist/index.html?wbdebug=1');
    await expect.poll(() => page.evaluate(() => !!window.__wbDebug)).toBe(true);
    await page.evaluate(() => window.__tick(5));
    await page.click('#m-inv1');
    await page.evaluate(() => window.__tick(25));
    const hat = await itemBounds(page, [91, 63, 208]);
    expect(hat.x1 - hat.x0).toBeGreaterThan(30);
    if (width === 1280) {
      await expect(page.locator('#inv-title')).toBeHidden();
      await expect(page.locator('#m-title')).toBeVisible();
    } else expect(hat.y0).toBeGreaterThan(hat.titleBottom + 8);
  });
}
