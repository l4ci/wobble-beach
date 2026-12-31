import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { allowLocalModes, openPlay } from './menu-entry';

// Regression for #358: the tournament end statistics must stay inside the viewport on phones.
async function finishedTournament(page: Page, lang: 'de' | 'en'): Promise<void> {
  const base = PRESETS.tournament;
  const preset = { ...base, 'bv.settings': JSON.stringify({ ...JSON.parse(base['bv.settings']), lang }) };
  await seedPage(page, { preset, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
  await allowLocalModes(page);
  await openPlay(page); await finishAnimations(page);
  await clickTile(page, '.modebtn[data-mode="tournament"]'); await finishAnimations(page);
  await page.click('#t-start'); await page.evaluate(() => window.__tick(10)); await finishAnimations(page);
  await page.evaluate(() => window.__wbDebug!.finishTournament());
  // A settings round trip re-renders the overlay in its finished stage.
  await page.click('#settings-button'); await page.click('#m-settings-back');
  await expect(page.locator('#t-statsbox table.stats')).toBeVisible();
  await finishAnimations(page);
}

const SIZES = [{ width: 320, height: 640 }, { width: 360, height: 640 }, { width: 430, height: 800 }, { width: 640, height: 360 }];
for (const lang of ['de', 'en'] as const) {
  for (const vp of SIZES) {
    test(`stats stay inside the viewport at ${vp.width}x${vp.height} (${lang}) @mobile`, async ({ page }) => {
      await page.setViewportSize(vp);
      await finishedTournament(page, lang);
      await expect(page.locator('#t-statsbox th')).toHaveCount(7);
      // The stats sit directly on the board since #1204 T7 (no card of their own): the box holds the label and the table.
      const card = await page.locator('#t-statsbox').boundingBox();
      expect(card!.x).toBeGreaterThanOrEqual(0);
      expect(card!.x + card!.width).toBeLessThanOrEqual(vp.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vp.width);
      const pod = await page.locator('#t-podium .podium').boundingBox();
      expect(pod!.x + pod!.width).toBeLessThanOrEqual(vp.width);
      // The stats table itself may scroll, but only inside its card.
      expect(await page.locator('.statscroll').evaluate(e => e.getBoundingClientRect().right)).toBeLessThanOrEqual(vp.width);
    });
  }
}
