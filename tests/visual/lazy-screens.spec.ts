import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

test.use({ locale: 'de-DE' });

// The shop, inventory, stats, replays and other late screens are fetched when first opened (#1878).
// The boot already holds the shared `shop-*` chunk, so after the boot this route only matches the shop screen's own one.
const SHOP_SCREEN = '**/assets/shop-*.js';

async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Test builds mount the late screens before the menu; `wblazy` keeps them to their first open, as in production before idle.
  await page.goto('/dist/index.html?wblazy=1');
  await expectBooted(page);
}

test('a late screen keeps the menu on show while it loads, then opens translated @desktop', async ({ page }) => {
  await boot(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(SHOP_SCREEN, async route => { requested = true; await held; await route.continue(); });
  await page.locator('#m-shop1').click();
  await expect.poll(() => requested).toBe(true);
  // No blank card while the module is on its way: the home screen stays.
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-shop')).toHaveCount(0);
  release();
  await expect(page.locator('#m-shop')).toBeVisible();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
  const label = await page.locator('#m-shop').getAttribute('aria-label') ?? '';
  const text = await page.locator('#m-shop').innerText();
  expect(`${label} ${text}`).not.toMatch(/\bscreens\.[a-zA-Z]+\.[a-zA-Z]/);
});

test('a screen that fails to load says so, and a tap on the notice tries again @desktop', async ({ page }, info) => {
  // WebKit keeps the aborted module for the page and, under Playwright, even across the reload the app does on a repeated failure.
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await boot(page);
  await page.route(SHOP_SCREEN, route => route.abort('internetdisconnected'));
  await page.locator('#m-shop1').click();
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.unroute(SHOP_SCREEN);
  await notice.click();
  await expect(page.locator('#m-shop')).toBeVisible();
});

// The game view (#2088): match-only code in its own chunk, fetched with the first match when the idle prefetch has not run.
const GAME_VIEW = '**/assets/game-view-*.js';
async function startBotMatch(page: Page) {
  await page.click('#m-playbig');
  await page.click('.modebtn[data-mode="bot"]');
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await page.click('#m-play');
}

test('the first match waits for the game view behind the start wait, then starts @desktop', async ({ page }) => {
  await boot(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(GAME_VIEW, async route => { requested = true; await held; await route.continue(); });
  await startBotMatch(page);
  await expect.poll(() => requested).toBe(true);
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  release();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', true);
});

test('a game view that fails to load says so, and a tap on the notice starts the match @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await boot(page);
  await page.route(GAME_VIEW, route => route.abort('internetdisconnected'));
  await startBotMatch(page);
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', true);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await page.unroute(GAME_VIEW);
  await notice.click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
});
