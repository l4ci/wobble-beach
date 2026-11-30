import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';
import { openPlay } from './menu-entry';
import { QUICK_ALTERNATIVES_MS } from '../../src/config/net';

/**
 * The search pill (#1719) takes a real touch tap: `input/pointer.ts` cancels touchstart/touchend outside its UI areas, so a
 * control outside them never gets a click. Both phones (Pixel 5, iPhone 13) tap Cancel in a bot match and on the home screen.
 * No pixels: behaviour only, on the real app with a held signalling socket (the search stays waiting).
 */
async function searchThenBot(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.route('**/api/ice', route => route.fulfill({ json: { iceServers: [] } }));
  await page.routeWebSocket(/.*/, () => {});
  await page.clock.install();
  await page.goto('/dist/index.html?wbdebug=1');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
  await openPlay(page);
  await page.click('#oc-quick');
  // The bot offer comes after the alternatives wait; skip it on the page clock.
  await page.clock.runFor(QUICK_ALTERNATIVES_MS + 500);
  await page.locator('#os-bot').tap();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#online-quick-bar')).toBeVisible();
}

test('search pill: a tap on Cancel ends the search in a bot match @mobile', async ({ page }) => {
  const errors: string[] = [];
  await searchThenBot(page, errors);
  await page.locator('#oq-cancel').tap();
  await expect(page.locator('#online-quick-bar')).toBeHidden();
  // The bot match goes on: the tap reached the pill, not the court or the menu.
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  expect(errors).toEqual([]);
});

test('search pill: a tap on Cancel ends the search on the home screen @mobile', async ({ page }) => {
  const errors: string[] = [];
  await searchThenBot(page, errors);
  await page.locator('#menubtn').tap();
  await expect(page.locator('#m-pause')).toBeVisible();
  await page.locator('#p-main').tap();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#online-quick-bar')).toBeVisible();
  await page.locator('#oq-cancel').tap();
  await expect(page.locator('#online-quick-bar')).toBeHidden();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  expect(errors).toEqual([]);
});
