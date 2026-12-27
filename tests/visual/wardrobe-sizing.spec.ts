import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { pickTab } from './wardrobe-tabs';
import { expect, test, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { PRESETS, unlockedWardrobe } from './presets';
import { deScreens } from '../../src/i18n/lang/de/screens';
import { esScreens } from '../../src/i18n/lang/es/screens';
import { waitForStable } from './wait-for-state';
import { editProfiles } from './seed-save';
import { expectPx } from '../support/menu-scale';

// A real touch context covers the 44px target requirement, including tablet portrait.
test.use({ hasTouch: true });

/**
 * Loads the menu and waits for the boot to end before the first click (compare #2138). A failed boot hides the loading
 * screen too and shows `#boot-error` instead: name it and the console errors at once rather than waiting out the test
 * timeout for a menu button that never comes (#2148).
 */
async function openMenu(page: Page, consoleErrors: string[], scene = true): Promise<void> {
  consoleErrors.length = 0;
  await page.goto('/dist/index.html');
  // The beach takes about 67 ms per frame at 3840x2160 without a GPU, and the waits below go frame by frame: tests of the drawer alone leave it out.
  if (!scene) await page.addStyleTag({ content: '#c{display:none}' });
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  const failed = await page.locator('#boot-error').count();
  expect(failed, `boot failed: ${failed ? await page.locator('#boot-error').textContent() : ''} ${consoleErrors.join(' | ')}`).toBe(0);
  await settleHome(page);
}

function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1024, 1366], [1280, 800], [1920, 1080]]) {
  test(`wardrobe variant targets activate across their whole box at ${width}x${height} @desktop @mobile`, async ({ page }) => {
    await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerInventory), clear: true });
    const consoleErrors = collectConsoleErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    for (const [horizontal, vertical] of [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]) {
      // Each point starts from the same equipment, independent of earlier taps and saves.
      await openMenu(page, consoleErrors);
      await page.click('#m-inv1');
      await page.click('[data-chip="head-top"]');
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
      expect(point.width).toBeGreaterThanOrEqual(32);
      expect(point.height).toBeGreaterThanOrEqual(32);
      expect(point.hit, `${width}x${height} target ${id} at ${horizontal},${vertical}`).toBe(id);
      await target.tap({ position: { x: point.x, y: point.y } });
      await expect(target, `${width}x${height} target ${id} at ${horizontal},${vertical}`).toHaveAttribute('aria-pressed', 'true');
      await page.click('#inv-buy');   // the dot only previews the colour; Equip saves it (#1237)
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].skin.parts))
        .toContain(id);
    }
  });
}

test('wardrobe sizing follows free area, preserves phone sizes and touch targets @desktop', async ({ page }, info) => {
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerHats) });
  const consoleErrors = collectConsoleErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const samples = [];
  for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1024, 1366], [1280, 800], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await openMenu(page, consoleErrors);
    await page.click('#m-inv1');
    await page.evaluate(() => document.fonts.ready);
    await waitForStable(page, () => [...document.querySelectorAll('#m-inventory .inv-cats .chip, #m-inventory #inv-back, #m-inventory .ov-head, #inv-grid .inv-color, #inv-grid .inv-main')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }), `the wardrobe at ${width}x${height}`);
    const chrome = () => page.locator('#m-inventory').evaluate(el => {
      const rect = (e: Element) => { const r = e.getBoundingClientRect(); return [r.x + (e.matches('.inv-cats .chip') ? e.parentElement!.scrollLeft : 0), r.y, r.width, r.height]; };
      return [...el.querySelectorAll('.inv-cats .chip, #inv-back, .ov-head')].map(rect);
    });
    const before = await chrome();
    const colors = await page.locator('#inv-grid').evaluate(grid => {
      const rect = grid.getBoundingClientRect();
      // #1122: the colour category is tiles; the painted disc keeps the 64px minimum, the tile is the target.
      const tiles = [...grid.querySelectorAll('.inv-main')].map(e => e.getBoundingClientRect());
      return { side: grid.querySelector('.inv-color')!.getBoundingClientRect().width, minTarget: Math.min(...tiles.map(r => Math.min(r.width, r.height))),
        gridHeight: rect.height, overflow: grid.scrollWidth > grid.clientWidth + 1 };
    });
    if (width === 390 || width === 1280) await page.screenshot({ path: info.outputPath(`colours-${width}.png`) });
    // Eyes: a short category; its previews take the drawer's one cell size like every other category (#2295).
    await page.click('[data-chip="eyes"]');
    // Native ResizeObserver work is allowed to settle after a category or viewport change: wait until what is read next holds still.
    await waitForStable(page, () => [...document.querySelectorAll<HTMLElement>('#inv-grid canvas, #inv-grid .inv-tile, #inv-grid .inv-dot, .inv-cats .chip, #inv-back, .ov-head')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, e instanceof HTMLCanvasElement ? e.width : 0]; }), `the items category at ${width}x${height}`);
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
    await page.click('[data-chip="head-top"]');
    await page.click('.inv-main[data-part="cap"]');
    await waitForStable(page, () => [...document.querySelectorAll<HTMLElement>('#inv-vbar .inv-sw, #inv-buybar')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, getComputedStyle(e).paddingLeft]; }), `the variant bar at ${width}x${height}`);
    const bar = await page.locator('#inv-vbar .inv-sw').first().evaluate(e => {
      const r = e.getBoundingClientRect(), css = getComputedStyle(e), z = Number.parseFloat(getComputedStyle(e.closest('#menu') ?? e).zoom) || 1;
      // Window pixels for the target; the painted width is in the menu's own lengths, like its padding (#2584).
      return { z, target: Math.min(r.width, r.height), paint: r.width / z - (innerHeight > innerWidth ? Number.parseFloat(getComputedStyle(e, '::before').left) + Number.parseFloat(getComputedStyle(e, '::before').right) - (e.matches('.dim') ? 4 : 0) : 2 * Number.parseFloat(css.paddingLeft)) };
    });
    if (width === 390 || width === 1280) await page.screenshot({ path: info.outputPath(`items-${width}.png`) });
    samples.push({ width, height, colors, items, bar, chrome: before, buybar: await page.locator('#inv-buybar').boundingBox() });
  }
  console.log(JSON.stringify(samples));
  await writeFile(info.outputPath('measurements.json'), JSON.stringify(samples, null, 2));
  // Rotate/resize the same mounted screen: the observer must repaint its backing store too.
  await page.click('[data-chip="eyes"]');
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
    expect(s.colors.gridHeight, 'the grid keeps its minimum').toBeGreaterThanOrEqual(s.height > s.width ? 136 : 180);
    expectPx(s.bar.target, s.height > s.width ? 44 : 32, s.bar.z, 'swatch target');   // measured at 1280x800: 38.390625 for 38.4; at 1024x768 37.375 for 37.38
    expect(s.colors.overflow).toBe(false);
    expect(s.items.fits).toBe(true);
    // The backing store is rounded to whole pixels, the shown size is fractional above factor 1: measured 121 for 121.47 at 1280x800 (0.47 px).
    expect(s.items.resolution).toBeGreaterThanOrEqual(s.items.thumb - 0.5);
    if (Math.min(s.width, s.height) < 600) {
      expect(s.items.thumb).toBe(64);
      expect(s.items.dot).toBe(9);
      expect(s.bar.paint, 'painted swatch in menu lengths').toBeCloseTo(32, 1);
    } else {
      expect(s.colors.side).toBeGreaterThanOrEqual(64);
      expect(s.items.thumb).toBeGreaterThan(64);
      expect(s.items.thumb).toBeLessThanOrEqual(128 * s.bar.z);   // 128 in the menu's own lengths; measured 165.75 = 112 x 1.48 at 1920x1080 (#2584)
      expect(s.items.label).toBeGreaterThan(13);
      expect(s.items.dot).toBeGreaterThan(9);
      expect(s.bar.paint, 'painted swatch in menu lengths').toBeCloseTo(32, 1);
    }
  }
});

/** Tile box and preview size in every category but Sets (sets keep their own card size). `height` is the tallest tile box,
 * `heights` the number of distinct box heights in the category: one when the price line, dots and name lines have reserved room. */
async function tileSizes(page: Page, label: string): Promise<Record<string, { tile: number; height: number; heights: number; thumb: number; columns: number }>> {
  // The chips render after the click resolves; under load an early read finds none and every check below passes empty.
  await expect(page.locator('#inv-cats [data-chip]').first()).toBeVisible();
  // Level 1 without Sets and Wobble itself, then Wobble's categories from the second row (#2608).
  const ids = (row: string) => page.locator(`${row} [data-chip]`).evaluateAll(els => els.map(e => (e as HTMLElement).dataset.chip!));
  const first = (await ids('#inv-cats')).filter(id => id !== 'sets' && id !== 'wobble');
  await pickTab(page, 'wobble');
  const chips = [...first, ...await ids('#inv-subcats')];
  expect(chips.length, `wardrobe categories at ${label}`).toBeGreaterThan(1);
  const sizes: Record<string, { tile: number; height: number; heights: number; thumb: number; columns: number }> = {};
  for (const chip of chips) {
    await pickTab(page, chip);
    await waitForStable(page, () => [...document.querySelectorAll<HTMLElement>('#inv-grid .inv-tile, #inv-grid canvas, #inv-grid img, #inv-grid .inv-color')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }), `${chip} at ${label}`);
    sizes[chip] = await page.locator('#inv-grid').evaluate(grid => {
      const tiles = [...grid.querySelectorAll('.inv-tile:not(.inv-set)')];
      const tile = tiles[0].getBoundingClientRect();
      const thumb = tiles[0].querySelector('canvas, .inv-main > img, .inv-x, .inv-color')!.getBoundingClientRect();
      const heights = tiles.map(e => Math.round(e.getBoundingClientRect().height));
      return { tile: Math.round(tile.width), height: Math.max(...heights), heights: new Set(heights).size, thumb: Math.round(thumb.width),
        columns: new Set(tiles.map(e => Math.round(e.getBoundingClientRect().left))).size };
    });
  }
  return sizes;
}

// #2295: one tile size in every category on large desktops; the item count changes only rows and scroll length.
// It runs in desktop and webkit on purpose: the tile height follows text wrapping, hyphenation and the name clamp,
// and those differ between Chromium and WebKit (Safari).
test('wardrobe tiles keep one size across categories on large desktops @desktop', async ({ page }) => {
  await seedPage(page, { preset: unlockedWardrobe(PRESETS.playerInventory), clear: true });
  const consoleErrors = collectConsoleErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The other height keeps the menu factor of the full one (cap 1.8 from 2.33 times the 960x600 base): the factor follows the window height since
  // #2584, so a height with another factor changes every size (columns too: measured 5 columns at 2560x1440, 7 at 2560x900) and says nothing about the free
  // area. At 3840 and 2560 wide the cap holds from 1400 high up: 1400 against 2160 (a third lower) and 2160 against 1440 (a half taller). 1920x1080 has no other height at its factor.
  for (const [width, height, lower] of [[3840, 2160, 1400], [2560, 1440, 2160], [1920, 1080, 0]]) {
    await page.setViewportSize({ width, height });
    await openMenu(page, consoleErrors, false);
    await page.click('#m-inv1');
    await page.evaluate(() => document.fonts.ready);
    const full = await tileSizes(page, `${width}x${height}`);
    console.log(`${width}x${height} ${JSON.stringify(full)}`);
    const one = Object.values(full)[0];
    for (const [chip, size] of Object.entries(full)) {
      expect({ tile: size.tile, thumb: size.thumb, height: size.height, heights: size.heights }, `${chip} at ${width}x${height}: ${JSON.stringify(full)}`)
        .toEqual({ tile: one.tile, thumb: one.thumb, height: one.height, heights: 1 });
      // A short category (eyes) does not stretch its tiles over the row: the row keeps the shared column count.
      expect(size.columns, `${chip} at ${width}x${height} stretches`).toBeGreaterThan(1);
    }
    if (!lower) continue;
    await page.setViewportSize({ width, height: lower });
    await page.click('[data-chip="color"]');
    const low = await tileSizes(page, `${width}x${lower}`);
    for (const [chip, size] of Object.entries(low)) {
      expect(size.tile, `${chip} at ${width}x${lower}: ${JSON.stringify(low)}`).toBe(Object.values(low)[0].tile);
      expect(size.thumb, `${chip} at ${width}x${lower} keeps the height-independent size`).toBe(full[chip].thumb);
      expect(size.height, `${chip} at ${width}x${lower} keeps the tile height`).toBe(full[chip].height);
    }
  }
});

/** The inventory player in `lang`, also owning the two longest names of the #2295 review: the German suit (soft hyphens)
 * and the Spanish costume (four words). The costume is seasonal; owning it puts it in the wardrobe out of season. */
function inventoryIn(lang: 'de' | 'es'): Record<string, string> {
  const base = unlockedWardrobe(PRESETS.playerInventory);
  return { ...editProfiles(base, p => ({ ...p, inventory: [...(p.inventory as string[]), 'lifeguardswimsuit', 'eastereggcostume'] })),
    'bv.settings': JSON.stringify({ ...JSON.parse(base['bv.settings']), lang }) };
}

const LONG_NAMES = { de: deScreens, es: esScreens } as const;

// #2295, #2814 (maintainer decision 2026-12-24, replaces the ellipsis of 2026-12-11): a roomy tile name takes at most two lines and a longer
// one gets smaller, so every tile keeps one height in every language and the tile shows the full name, as its accessible name and the item panel do.
for (const lang of ['de', 'es'] as const) {
  test(`wardrobe tiles keep one height in ${lang} on large desktops @desktop`, async ({ page }) => {
    await seedPage(page, { preset: inventoryIn(lang), clear: true });
    const consoleErrors = collectConsoleErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [width, height] of [[3840, 2160], [2560, 1440], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await openMenu(page, consoleErrors, false);
      await page.click('#m-inv1');
      await page.evaluate(() => document.fonts.ready);
      const full = await tileSizes(page, `${lang} ${width}x${height}`);
      console.log(`${lang} ${width}x${height} ${JSON.stringify(full)}`);
      const one = Object.values(full)[0];
      for (const [chip, size] of Object.entries(full)) {
        expect({ tile: size.tile, height: size.height, heights: size.heights }, `${lang} ${chip} at ${width}x${height}: ${JSON.stringify(full)}`)
          .toEqual({ tile: one.tile, height: one.height, heights: 1 });
      }
      await page.click('[data-chip="body"]');
      for (const part of ['lifeguardswimsuit', 'eastereggcostume']) {
        const name = LONG_NAMES[lang][`screens.item.${part}` as keyof typeof LONG_NAMES[typeof lang]] as string;
        const tile = page.locator(`#inv-grid .inv-main[data-part="${part}"]`);
        const lines = await tile.locator('.cosmetic-name b').evaluate(b => Math.round(b.getBoundingClientRect().height / (parseFloat(getComputedStyle(b).lineHeight) * (Number.parseFloat(getComputedStyle(b.closest('#menu') ?? b).zoom) || 1))));   // the rect is in window pixels, the line height in menu lengths (#2584)
        expect(lines, `${lang} ${part} name lines at ${width}x${height}`).toBeLessThanOrEqual(2);
        expect(await tile.locator('.cosmetic-name b').evaluate(b => ({ clamp: getComputedStyle(b).webkitLineClamp, cut: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 2 })),
          `${lang} ${part} whole name at ${width}x${height}`).toEqual({ clamp: 'none', cut: false });
        // Soft hyphens may or may not reach the accessible name; the words must.
        const spoken = new RegExp(name.split('\u00ad').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\u00ad?'));
        await expect(tile, `${lang} ${part} accessible name`).toHaveAccessibleName(spoken);
        await tile.click();
        const panel = page.locator('#inv-foot .cosmetic-name b');
        await expect(panel).toHaveText(name);
        expect(await panel.evaluate(b => b.scrollHeight <= b.clientHeight + 1), `${lang} ${part} full name in the item panel`).toBe(true);
      }
    }
  });
}
