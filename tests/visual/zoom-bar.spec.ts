import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted, waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';
import { openReplayFixture } from './replay-viewer-helpers';

/** In-game zoom-out (#1559): the zoom bar opened from Settings, live preview, Cancel, Escape, Save and where the stored value applies. */

/** Fit scale of the desktop project (1280x800): CSS px per field unit at Default. */
const FIT = Math.min(1280 / 800, 800 / 600);
const scale = (page: Page) => page.evaluate(() => window.__wbDebug!.sceneView().s);
/** The value in percent, with or without the space the language puts before %. */
const pct = (n: number) => new RegExp(`^${n}\\s?%$`);
const stored = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('bv.settings') ?? '{}') as { viewZoom?: number }).viewZoom ?? null);

async function boot(page: Page) {
  // Seed once per tab, so a reload keeps what the app stored.
  await page.addInitScript(preset => {
    if (sessionStorage.getItem('zoom-seeded')) return;
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    sessionStorage.setItem('zoom-seeded', '1');
  }, PRESETS.player);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
}
async function openZoomFromSettings(page: Page) {
  await page.click('#settings-tab-display');
  await page.click('#settings-zoom');
  await expect(page.locator('#m-zoom')).toBeVisible();
  await expect(page.locator('#m-settings')).toBeHidden();
  await expect(page.locator('#zoom-slider')).toBeFocused();
}
async function expectBackInSettings(page: Page) {
  await expect(page.locator('#m-zoom')).toBeHidden();
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#s-display')).toBeVisible();
  await expect(page.locator('#settings-zoom')).toBeFocused();
}

test('zoom bar from the main menu: live over a still court, Cancel restores, Save stores, survives a reload and stays off the menus @desktop', async ({ page }) => {
  await boot(page);
  // The lobby camera zooms in on the wobble; the stored court zoom must leave that view as it is.
  await expect.poll(() => scale(page)).toBeGreaterThan(FIT);
  const menu = await scale(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
  await expect(page.locator('#settings-zoom-value')).toHaveText(pct(100));
  await openZoomFromSettings(page);
  const slider = page.locator('#zoom-slider');
  await expect(slider).toHaveAttribute('min', '0.5');
  await expect(slider).toHaveAttribute('max', '1');
  await expect(slider).toHaveValue('1');
  await expect.poll(() => scale(page)).toBeCloseTo(FIT, 6);
  await slider.fill('0.5');
  await expect(page.locator('#zoom-value')).toHaveText(pct(50));
  await expect.poll(() => scale(page)).toBeCloseTo(FIT * 0.5, 6);
  // Moving the slider stores nothing.
  expect(await stored(page)).toBeNull();
  await page.click('#zoom-cancel');
  await expectBackInSettings(page);
  expect(await stored(page)).toBeNull();
  await expect(page.locator('#settings-zoom-value')).toHaveText(pct(100));

  await openZoomFromSettings(page);
  await slider.fill('0.6');
  await page.click('#zoom-save');
  await expectBackInSettings(page);
  await expect.poll(() => stored(page)).toBe(0.6);
  await expect(page.locator('#settings-zoom-value')).toHaveText(pct(60));
  // Menus keep Default at every stored value.
  await expect.poll(() => scale(page)).toBeCloseTo(FIT, 6);

  // A fresh load of the start page (a plain reload would reopen the Settings route).
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  expect(await stored(page)).toBe(0.6);
  await expect.poll(() => scale(page)).toBeCloseTo(menu, 6);
  await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await expect.poll(() => scale(page)).toBeCloseTo(FIT * 0.6, 6);
});

test('zoom bar from the pause: arrow keys move the slider live over the frozen match, Escape restores @desktop', async ({ page }) => {
  await boot(page);
  await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await expect.poll(() => scale(page)).toBeCloseTo(FIT, 6);
  await page.click('#menubtn'); await page.click('#p-settings');
  await openZoomFromSettings(page);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#zoom-slider')).toHaveValue('0.99');
  await expect(page.locator('#zoom-value')).toHaveText(pct(99));
  await expect.poll(() => scale(page)).toBeCloseTo(FIT * 0.99, 6);
  await page.keyboard.press('Escape');
  await expectBackInSettings(page);
  expect(await stored(page)).toBeNull();
  await expect.poll(() => scale(page)).toBeCloseTo(FIT, 6);
});

test('a phone in portrait has no range: the entry is disabled with a note @mobile', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
  await expect(page.locator('#settings-zoom')).toBeDisabled();
  await expect(page.locator('#settings-zoom-note')).toBeVisible();
  await expect(page.locator('#settings-zoom-value')).toHaveText(pct(100));
});

test('the stored zoom applies in the replay viewer and leaves the replay list at Default @desktop', async ({ page }) => {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings') ?? '{}'), viewZoom: 0.5 }));
  }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, test.info().timeout);
  await page.evaluate(() => window.__tick(5));
  await openReplayFixture(page);
  await expect(page.locator('#m-replay-viewer')).toBeVisible();
  await page.evaluate(() => window.__tick(2));
  expect(await scale(page)).toBeCloseTo(FIT * 0.5, 6);
  await page.click('#replay-close');
  await expect(page.locator('#m-replay-viewer')).toBeHidden();
  await page.evaluate(() => window.__tick(2));
  expect(await scale(page)).not.toBeCloseTo(FIT * 0.5, 6);
});
