import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

async function boot(page: Page) {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  // Real clock on purpose: the focus move runs on a 30 ms timer that the determinism harness would freeze.
  await page.goto('/dist/index.html');
  await page.locator('#m-playbig').waitFor();
}
const focusInside = (page: Page, screen: string) => page.evaluate(s => !!document.getElementById(s)?.contains(document.activeElement), screen);

test('Enter on a tabbed-to button moves focus into the new screen @desktop', async ({ page }) => {
  await boot(page);
  await page.locator('#m-playbig').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect.poll(() => focusInside(page, 'm-sub')).toBe(true);
});

test('a pointer click does not move focus into the new screen @desktop', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  await expect(page.locator('#m-sub')).toBeVisible();
  await page.waitForTimeout(150);   // negative, real wait: focus must not move, so there is no state to wait for
  expect(await focusInside(page, 'm-sub')).toBe(false);
});

test('Escape back keeps focus on the screen shown @desktop', async ({ page }) => {
  await boot(page);
  await page.locator('#m-playbig').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => focusInside(page, 'm-sub')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect.poll(() => focusInside(page, 'm-step1')).toBe(true);
});
