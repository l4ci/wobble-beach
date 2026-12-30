import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { focusMark } from '../support/focus-mark';
import { settleHome } from './menu-entry';

async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
}
const ring = (page: Page) => focusMark(page.locator('#menubtn'));

async function startMatch(page: Page) {
  await boot(page);
  await settleHome(page);
  await page.click('#m-playbig'); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(200));
}

test('menu button shows no ring after the pause menu closes by pointer @desktop @mobile', async ({ page }) => {
  await startMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  // The pause board hides the menu button and carries the only X (#1204); the pointer closes the pause there.
  await expect(page.locator('#menubtn')).toBeHidden();
  await page.click('#p-close'); await finishAnimations(page);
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

test('menu button keeps its keyboard focus mark @desktop', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit does not Tab onto buttons by default');
  await startMatch(page);
  // In a match the menu button is the only focusable control: one Tab from the page reaches it. Tabbing past it
  // leaves the page, and the blur pauses the match (the pause board then hides the button, #1204).
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  await expect(page.locator('#menubtn')).toBeFocused();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  expect(await ring(page)).toBe('edge');
});
