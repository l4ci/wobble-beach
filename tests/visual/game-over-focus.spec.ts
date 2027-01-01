import { expect, test } from '../support/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { reachGameOver } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

test('local result board: Tab enters from the court and wraps through the toolbar @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, 30_000);
  await reachGameOver(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab'); await expect(page.locator('#go-new')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#go-exit')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#gameover .go-facts-toggle')).toBeFocused();   // the folded match facts (#3259)
  await page.keyboard.press('Tab'); await expect(page.locator('#menubtn')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#settings-button')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#go-new')).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#settings-button')).toBeFocused();
});
