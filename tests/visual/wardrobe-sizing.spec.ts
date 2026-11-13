import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { PRESETS } from './presets';

// A real touch context covers the 44px target requirement, including tablet portrait.
test.use({ hasTouch: true });

for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1024, 1366], [1280, 800], [1920, 1080]]) {
  test(`wardrobe variant targets activate across their whole box at ${width}x${height} @desktop @mobile`, async ({ page }) => {
    await page.addInitScript(preset => {
      localStorage.clear();
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    }, PRESETS.playerInventory);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    for (const [horizontal, vertical] of [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]) {
      // Each point starts from the same equipment, independent of earlier taps and saves.
      await page.goto('/dist/index.html');
      await page.click('#m-inv1');
      await page.click('[data-cat="head-top"]');
      await page.click('.inv-main[data-part="cap"]');
      await page.evaluate(() => document.fonts.ready);
      const id = await page.locator('#inv-vbar .inv-sw:not(.on):not(.dim)').first().getAttribute('data-id');
      const target = page.locator(`#inv-vbar .inv-sw[data-id="${id}"]`);
      await target.scrollIntoViewIfNeeded();
      const point = await target.evaluate((el, [horizontal, vertical]) => {
        const r = el.getBoundingClientRect();
        // Native touch coordinates round to CSS pixels; avoid the shared subpixel boundary.
        const x = 3 + (r.width - 6) * horizontal, y = 3 + (r.height - 6) * vertical;
        return { x, y, width: r.width, height: r.height,
          hit: document.elementFromPoint(r.x + x, r.y + y)?.closest('.inv-sw')?.getAttribute('data-id') ?? null };
      }, [horizontal, vertical]);
      expect(point.width).toBeGreaterThanOrEqual(44);
      expect(point.height).toBeGreaterThanOrEqual(44);
      expect(point.hit, `${width}x${height} target ${id} at ${horizontal},${vertical}`).toBe(id);
      await target.tap({ position: { x: point.x, y: point.y } });
      await expect(target, `${width}x${height} target ${id} at ${horizontal},${vertical}`).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts))
        .toContain(id);
    }
  });
}

test('wardrobe sizing follows free area, preserves phone sizes and touch targets @desktop', async ({ page }, info) => {
  await page.addInitScript(preset => {
    for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
  }, PRESETS.playerHats);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const samples = [];
  for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1024, 1366], [1280, 800], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/dist/index.html');
    await page.click('#m-inv1');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(100);
    const chrome = () => page.locator('#m-inventory').evaluate(el => {
      const rect = (e: Element) => { const r = e.getBoundingClientRect(); return [r.x + (e.matches('.inv-cat') ? e.parentElement!.scrollLeft : 0), r.y, r.width, r.height]; };
      return [...el.querySelectorAll('.inv-cat, #inv-title, #inv-back, .shopgold')].map(rect);
    });
    const before = await chrome();
    const colors = await page.locator('#inv-grid').evaluate(grid => {
      const rect = grid.getBoundingClientRect();
      const swatches = [...grid.querySelectorAll('.inv-swatch')].map(e => e.getBoundingClientRect());
      return { side: swatches[0].width, minTarget: Math.min(...swatches.map(r => Math.min(r.width, r.height))),
        occupied: (Math.max(...swatches.map(r => r.bottom)) - rect.top) / grid.clientHeight,
        overflow: grid.scrollWidth > grid.clientWidth + 1 };
    });
    if (width === 390 || width === 1280) await page.screenshot({ path: info.outputPath(`colours-${width}.png`) });
    await page.click('[data-cat="head-top"]');
    // Native ResizeObserver work is allowed to settle after a category or viewport change.
    await page.waitForTimeout(100);
    const items = await page.locator('#inv-grid').evaluate(grid => {
      const cv = grid.querySelector<HTMLCanvasElement>('canvas')!;
      const box = cv.getBoundingClientRect();
      const tiles = [...grid.querySelectorAll('.inv-tile')].map(e => e.getBoundingClientRect());
      return { thumb: box.width, resolution: cv.width, label: Number.parseFloat(getComputedStyle(grid.querySelector('.inv-main')!).fontSize),
        dot: grid.querySelector('.inv-dot')!.getBoundingClientRect().width,
        columns: new Set(tiles.map(r => Math.round(r.left))).size,
        fits: tiles.every(r => r.left >= grid.getBoundingClientRect().left && r.right <= grid.getBoundingClientRect().right + 1) };
    });
    expect(await chrome(), 'category selection preserves wardrobe chrome').toEqual(before);
    await page.click('.inv-main[data-part="cap"]');
    await page.waitForTimeout(100);
    const bar = await page.locator('#inv-vbar .inv-sw').first().evaluate(e => {
      const r = e.getBoundingClientRect(), css = getComputedStyle(e);
      return { target: Math.min(r.width, r.height), paint: r.width - 2 * Number.parseFloat(css.paddingLeft) };
    });
    if (width === 390 || width === 1280) await page.screenshot({ path: info.outputPath(`items-${width}.png`) });
    samples.push({ width, height, colors, items, bar, chrome: before, buybar: await page.locator('#inv-buybar').boundingBox() });
  }
  console.log(JSON.stringify(samples));
  await writeFile(info.outputPath('measurements.json'), JSON.stringify(samples, null, 2));
  // Rotate/resize the same mounted screen: the observer must repaint its backing store too.
  for (const [width, height] of [[390, 844], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('#inv-grid canvas').first().evaluate(cv => {
      const canvas = cv as HTMLCanvasElement;
      const side = canvas.getBoundingClientRect().width;
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      return { sized: innerWidth === 390 ? side === 64 : side > 64,
        sharp: canvas.width >= side, painted: pixels.some((value, i) => i % 4 === 3 && value > 0) };
    })).toEqual({ sized: true, sharp: true, painted: true });
  }
  for (const s of samples) {
    expect(s.colors.minTarget).toBeGreaterThanOrEqual(44);
    expect(s.bar.target).toBeGreaterThanOrEqual(44);
    expect(s.colors.overflow).toBe(false);
    expect(s.items.fits).toBe(true);
    expect(s.items.resolution).toBeGreaterThanOrEqual(s.items.thumb);
    if (Math.min(s.width, s.height) < 600) {
      expect(s.items.thumb).toBe(64);
      expect(s.items.dot).toBe(9);
      expect(s.bar.paint).toBe(32);
    } else {
      expect(s.colors.side).toBeGreaterThan(44);
      expect(s.colors.occupied).toBeGreaterThan(0.75);
      expect(s.items.thumb).toBeGreaterThan(64);
      expect(s.items.thumb).toBeLessThanOrEqual(128);
      expect(s.items.label).toBeGreaterThan(13);
      expect(s.items.dot).toBeGreaterThan(9);
      expect(s.bar.paint).toBeGreaterThan(32);
    }
  }
});
