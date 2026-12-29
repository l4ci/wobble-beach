import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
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
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'zoom-seeded' } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
}
/** The scale of the settled home view. The menu shows before the first game tick aims the camera; until then the scale is still FIT (#2917). */
async function homeScale(page: Page): Promise<number> {
  await expect.poll(() => scale(page)).toBeGreaterThan(FIT);
  return scale(page);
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
  const menu = await homeScale(page);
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
  // Returning to a home-backed card restores Home; the stored zoom only changes matches.
  await expect.poll(() => scale(page)).toBeCloseTo(menu, 6);

  // A fresh load of the start page (a plain reload would reopen the Settings route).
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  expect(await stored(page)).toBe(0.6);
  await expect.poll(() => scale(page)).toBeCloseTo(menu, 6);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await expect.poll(() => scale(page)).toBeCloseTo(FIT * 0.6, 6);
});

test('zoom bar from the pause: arrow keys move the slider live over the frozen match, Escape restores @desktop', async ({ page }) => {
  await boot(page);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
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
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' }, () => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings') ?? '{}'), viewZoom: 0.5 }));
  });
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

// Any hide that is not Save or Cancel drops the unsaved preview, as Cancel would: the router showing another screen
// (rematch, room screens) or the whole menu closing (online end, opponent left: settings-ui and wire/online close the menu).
for (const how of ['router', 'menu'] as const) test(`a bar hidden by the ${how} drops the unsaved preview @desktop`, async ({ page }) => {
  await boot(page);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.click('#menubtn'); await page.click('#p-settings');
  await openZoomFromSettings(page);
  await page.locator('#zoom-slider').fill('0.5');
  await expect.poll(() => scale(page)).toBeCloseTo(FIT * 0.5, 6);
  await page.evaluate(how => {
    if (how === 'router') document.getElementById('m-zoom')!.hidden = true;
    else document.getElementById('menu')!.classList.add('hidden');
  }, how);
  await expect.poll(() => scale(page)).toBeCloseTo(FIT, 6);
  expect(await stored(page)).toBeNull();
  await expect(page.locator('#m-zoom')).toBeHidden();
});

test('main menu: a bar hidden by the router also drops the still court @desktop', async ({ page }) => {
  await boot(page);
  const menu = await homeScale(page);
  await page.click('#settings-button');
  await openZoomFromSettings(page);
  await page.locator('#zoom-slider').fill('0.5');
  await expect.poll(() => scale(page)).toBeCloseTo(FIT * 0.5, 6);
  // Settings restores the home camera after the preview court closes.
  await page.evaluate(() => { document.getElementById('m-zoom')!.hidden = true; document.getElementById('m-settings')!.hidden = false; });
  await expect.poll(() => scale(page)).toBeCloseTo(menu, 6);
  expect(await stored(page)).toBeNull();
});

// After the bar, Settings keeps its way back (#1559 review): Close and Escape leave it, from the main menu and from the pause.
for (const origin of ['menu', 'pause'] as const) for (const end of ['cancel', 'save'] as const) for (const leave of ['close', 'escape'] as const) {
  test(`from the ${origin}: after ${end}, ${leave} leaves Settings @desktop`, async ({ page }) => {
    await boot(page);
    if (origin === 'pause') {
      await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
      await page.click('#menubtn'); await page.click('#p-settings');
    } else await page.click('#settings-button');
    await openZoomFromSettings(page);
    await page.locator('#zoom-slider').fill('0.7');
    await page.click(end === 'save' ? '#zoom-save' : '#zoom-cancel');
    await expectBackInSettings(page);
    if (leave === 'close') await page.click('#m-settings-back'); else await page.keyboard.press('Escape');
    await expect(page.locator('#m-settings')).toBeHidden();
    if (origin === 'menu') {
      await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
      return;
    }
    await expect(page.locator('#m-pause')).toBeVisible();
    await page.click('#p-resume');
    await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
    await expect.poll(() => scale(page)).toBeCloseTo(end === 'save' ? FIT * 0.7 : FIT, 6);
  });
}

test('a resize to a window with no range keeps the stored value through Save @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await openZoomFromSettings(page);
  await page.locator('#zoom-slider').fill('0.6');
  await page.click('#zoom-save');
  await expect.poll(() => stored(page)).toBe(0.6);
  await page.click('#settings-zoom');
  await page.locator('#zoom-slider').fill('0.8');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#zoom-slider')).toHaveAttribute('min', '1');
  await page.click('#zoom-save');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect.poll(() => stored(page)).toBe(0.6);
});

// AC-6 through src/input/pointer.ts: a mouse drag aimed at one field point moves the player the same way at Default and at 50%.
test('a mouse drag acts on the same field position at Default and at 50% @desktop', async ({ page, browser }) => {
  const runAt = async (zoom: number | null) => {
    const p = zoom === null ? page : await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const preset = zoom === null ? PRESETS.player : { ...PRESETS.player, 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS.player['bv.settings']), viewZoom: zoom }) };
    await seedPage(p, { preset, clock: 'deterministic' });
    // Each press asks for the pointer lock. A granted lock replaces the drag: the player holds its place until the mouse moves on. The answer
    // comes at any time, also between the press and the ticks (#3106), so the browser refuses here and the drag stays.
    await p.addInitScript(() => { HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error('refused by the test')); });
    await p.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(p, test.info().timeout);
    await p.evaluate(() => window.__tick(5));
    await openPlay(p); await clickTile(p, '.modebtn[data-mode="bot"]'); await p.click('#m-play');
    await expect(p.locator('#menu')).toHaveClass(/\bhidden\b/);
    // The countdown holds the player still: run until the ball is in play.
    expect(await p.evaluate(() => {
      const phase = () => window.__wbDebug!.session().match.phase;
      for (let n = 0; n < 1500 && phase() !== 'play'; n++) window.__tick(1);
      return phase();
    })).toBe('play');
    const v = await p.evaluate(() => window.__wbDebug!.sceneView());
    expect(v.s).toBeCloseTo(FIT * (zoom ?? 1), 6);
    await p.mouse.move(v.ox + 330 * v.s, v.oy + 420 * v.s);
    await p.mouse.down();
    await p.evaluate(() => window.__tick(40));
    const x = await p.evaluate(() => window.__wbDebug!.session().match.blobs[0].x);
    await p.mouse.up();
    if (p !== page) await p.close();
    return x;
  };
  const base = await runAt(null), low = await runAt(0.5);
  expect(base).toBeGreaterThan(200);
  expect(low).toBeCloseTo(base, 6);
});
