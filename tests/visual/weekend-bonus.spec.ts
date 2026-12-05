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
    if (active) await expect(home).toHaveText('Weekend ×2');
    else await expect(home).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`weekend-home-${active}.png`) });
    await openPlay(page);
    await finishAnimations(page);
    const play = page.locator('#m-sub .weekend-bonus');
    if (active) await expect(play).toHaveText('Weekend ×2');
    else await expect(play).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`weekend-play-${active}.png`) });
    expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
  });
}

// #1968 AC-2/AC-3: the menu keyboard (the pad's path) reaches the badge from the event entry; Enter opens the details, Back closes them.
test('Weekend Bonus badge: arrow focus, Enter opens, Escape returns the focus @desktop', async ({ page }) => {
  await page.clock.setFixedTime(Date.parse('2026-11-22T12:00:00Z'));
  await page.addInitScript(preset => { for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value); }, PRESETS.player);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-playbig')).toBeVisible();
  for (const [screen, start] of [['#m-step1', '#m-event'], ['#m-sub', '#weekly-event-toggle']] as const) {
    if (screen === '#m-sub') await openPlay(page);
    await finishAnimations(page);
    const badge = page.locator(`${screen} .weekend-bonus`);
    await page.locator(start).focus();
    await page.keyboard.press('ArrowUp');
    await expect(badge).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(`${screen} .weekend-pop`)).toBeVisible();
    await expect(page.locator(`${screen} .weekend-pop .pclose`)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator(`${screen} .weekend-pop`)).toHaveCount(0);
    await expect(badge).toBeFocused();
  }
});
