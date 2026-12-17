import { expect, test } from '@playwright/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { reachGameOver } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';
import { editProfiles } from './seed-save';

test('settled result announces the newly opened rarity once @desktop', async ({ page }) => {
  const preset = editProfiles(PRESETS.twoPlayers, (p, i) => i === 0 ? { ...p, stats: { xp: 8099, games: 100, wins: 50, losses: 50, points: 1000, pointsAgainst: 1000 } } : p);
  preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), lang: 'en' });
  await seedPage(page, { preset, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, 30_000);
  // Count actual toast insertions, including one that might otherwise reappear after dismissal.
  await page.evaluate(() => {
    const titles: string[] = [];
    document.documentElement.dataset.rarityToastCount = '0';
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && node.matches('.toast-item') && node.dataset.title === 'Shell items unlocked') titles.push(node.dataset.title);
      }
      document.documentElement.dataset.rarityToastCount = String(titles.length);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await reachGameOver(page);
  await page.evaluate(() => {
    // Court toasts use one slot; let earlier achievement announcements leave it first.
    for (let frame = 0; frame < 900 && !document.querySelector('.toast-item[data-title="Shell items unlocked"]'); frame++) window.__tick(1);
  });
  await expect(page.locator('.toast-item[data-title="Shell items unlocked"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('html')).toHaveAttribute('data-rarity-toast-count', '1');
});
