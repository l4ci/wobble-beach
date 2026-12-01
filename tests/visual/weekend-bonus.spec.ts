import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

for (const active of [true, false]) {
  test(`Weekend Bonus built home and play ${active ? 'active' : 'inactive'} @desktop @mobile`, async ({ page }) => {
    await page.addInitScript(preset => { (window as unknown as { __preset: object }).__preset = preset; }, PRESETS.player);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    // Deterministic harness base is Thursday; shift only the wall clock to Sunday for the active scenario.
    await page.addInitScript(enabled => {
      const original = Date.now;
      Date.now = () => original() + (enabled ? 3 * 86400000 : 0);
    }, active);
    await page.goto('/dist/index.html?wbdebug=1');
    await waitForBuildBoot(page, test.info().timeout);
    await page.evaluate(() => { window.__tick(1); });
    await finishAnimations(page);
    const home = page.locator('#m-step1 .weekend-bonus');
    if (active) await expect(home).toContainText('Weekend Bonus');
    else await expect(home).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`weekend-home-${active}.png`) });
    await openPlay(page);
    await finishAnimations(page);
    const play = page.locator('#m-sub .weekend-bonus');
    if (active) await expect(play).toContainText('Weekend Bonus');
    else await expect(play).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`weekend-play-${active}.png`) });
    expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
  });
}
