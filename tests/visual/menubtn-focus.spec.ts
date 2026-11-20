import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function boot(page: Page) {
  await page.addInitScript(p => { (window as unknown as { __preset: unknown }).__preset = p; }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
}
const ring = (page: Page) => page.locator('#menubtn').evaluate(el => getComputedStyle(el).outlineStyle);

async function startMatch(page: Page) {
  await boot(page);
  await page.click('#m-playbig'); await page.click('[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(200));
}

test('menu button shows no ring after the pause menu closes by pointer @desktop @mobile', async ({ page }) => {
  await startMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await page.click('#menubtn'); await finishAnimations(page);
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#menubtn')).not.toBeFocused();
  expect(await ring(page)).toBe('none');
});

test('menu button opened by pointer shows no ring when Esc closes the pause menu @desktop @mobile', async ({ page }) => {
  await startMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  await page.keyboard.press('Escape'); await finishAnimations(page);
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  expect(await ring(page)).toBe('none');
});

test('menu button keeps its keyboard ring @desktop', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit does not Tab onto buttons by default');
  await startMatch(page);
  await page.locator('#menubtn').focus();
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#menubtn')).toBeFocused();
  expect(await ring(page)).toBe('solid');
});
