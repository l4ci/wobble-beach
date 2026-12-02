import { expect, test } from '@playwright/test';
import { openPlay } from './menu-entry';
import { PRESETS } from './presets';

for (const [screen, chip, dropdown, scroller] of [
  ['solo', '#cu-speedup', '#cu-jump', '#m-step2'],
  ['tournament', '#tcu-speedup', '#tcu-jump', '#t-rules-pop .board-body'],
  ['online', '#ol-custom-13', '#ol-custom-14', '#m-online'],
] as const) {
  test(`${screen} custom rule picks keep position and focus in the app @desktop @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(preset => {
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    }, PRESETS.playerGold);
    await page.goto('/dist/index.html');
    await openPlay(page);
    if (screen === 'online') {
      await page.locator('#oc-friend').click();
      await page.locator('#ol-rules button').last().click();
    }
    else {
      await page.locator(`[data-mode="${screen === 'solo' ? 'bot' : 'tournament'}"]`).click();
      await page.locator(screen === 'solo' ? '#c-rules button' : '#t-rules button').last().click();
      if (screen === 'tournament') await page.locator('#t-rules-edit').click();
    }
    await page.evaluate(() => document.fonts.ready);
    const offset = () => page.locator(scroller).evaluate(el => el.scrollTop);
    for (const index of [1, 0]) {
      const button = page.locator(`${chip} button`).nth(index);
      await button.scrollIntoViewIfNeeded();
      const before = await offset();
      expect(before, 'rule list is scrolled far down').toBeGreaterThan(100);
      if (info.project.use.hasTouch) await button.tap(); else await button.click();
      expect(await offset()).toBe(before);
      await expect(button).toBeFocused();
      await expect(button).toHaveClass(/on/);
    }
    const combo = page.locator(`${dropdown} [role=combobox]`);
    await combo.scrollIntoViewIfNeeded();
    if (info.project.use.hasTouch) await combo.tap(); else await combo.click();
    const option = page.locator(`${dropdown} [role=option]`).last();
    const selected = await option.textContent();
    const before = await offset();
    if (info.project.use.hasTouch) await option.tap(); else await option.click();
    await expect(combo).toContainText(selected!.trim());
    expect(await offset()).toBe(before);
    await expect(combo).toBeFocused();
  });
}
