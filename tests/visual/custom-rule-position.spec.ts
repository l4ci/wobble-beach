import { expect, test } from '@playwright/test';
import { openPlay } from './menu-entry';
import { PRESETS } from './presets';

for (const [screen, chip, dropdown, scroller] of [
  ['solo', '#cu-deuce', '#cu-touch', '#m-step2'],
  ['tournament', '#tcu-deuce', '#tcu-touch', '#t-rules-pop .board-body'],
  ['online', '#olcu-deuce', '#olcu-touch', '#m-online'],
] as const) {
  test(`${screen} custom rule picks keep position and focus in the app @desktop @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 390 });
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
    // Basic has five rows, including the binary lead rule and the final touches dropdown.
    await page.locator('[role=tab][data-tab=basic]:visible').click();
    const tabs = page.locator('[role=tab]:visible');
    await expect(tabs).toHaveCount(3);
    const help = page.locator(`${chip}`).locator('..').locator('.helpbtn');
    const selectedBefore = await page.locator(`${chip} .on`).textContent();
    if (info.project.use.hasTouch) await help.tap(); else await help.click();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[role=tooltip]:visible')).toBeVisible();
    if (info.project.use.hasTouch) await help.tap(); else await help.press('Escape');
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`${chip} .on`)).toHaveText(selectedBefore!);
    const offset = () => page.locator(scroller).evaluate(el => el.scrollTop);
    for (const index of [1, 0]) {
      const button = page.locator(`${chip} button`).nth(index);
      await button.scrollIntoViewIfNeeded();
      const before = await offset();
      expect(before, 'chip starts more than 100 px from the top').toBeGreaterThan(100);
      console.log('SCROLL-START', screen, 'chip', index, before);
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
    expect(before, 'dropdown starts more than 100 px from the top').toBeGreaterThan(100);
    console.log('SCROLL-START', screen, 'dropdown', before);
    if (info.project.use.hasTouch) await option.tap(); else await option.click();
    await expect(combo).toContainText(selected!.trim());
    expect(await offset()).toBe(before);
    await expect(combo).toBeFocused();
  });
}

for (const screen of ['solo', 'tournament', 'online'] as const) {
  test(`${screen} rule tabs and help use the gamepad without changing rules @desktop`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(preset => {
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      Reflect.set(window, '__rulePad', pad);
      Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
    }, PRESETS.playerGold);
    const pad = async (button: number) => {
      for (const pressed of [true, false]) await page.evaluate(async ({ button, pressed }) => {
        const pad = Reflect.get(window, '__rulePad') as { buttons: { pressed: boolean; value: number }[] };
        pad.buttons[button] = { pressed, value: pressed ? 1 : 0 };
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      }, { button, pressed });
    };
    await page.goto('/dist/index.html'); await openPlay(page);
    if (screen === 'online') { await page.locator('#oc-friend').click(); await page.locator('#ol-rules button').last().click(); }
    else {
      await page.locator(`[data-mode="${screen === 'solo' ? 'bot' : 'tournament'}"]`).click();
      await page.locator(screen === 'solo' ? '#c-rules button' : '#t-rules button').last().click();
      if (screen === 'tournament') await page.locator('#t-rules-edit').click();
    }
    const tabs = page.locator('[role=tab]:visible');
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await tabs.first().focus();
    await expect(tabs.first()).toBeFocused();
    await pad(15);
    await expect(tabs.nth(1)).toBeFocused(); await pad(0);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).toBeFocused();
    await tabs.nth(1).press('ArrowRight');
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(2)).toBeFocused();
    const prefix = screen === 'solo' ? 'cu-' : screen === 'tournament' ? 'tcu-' : 'olcu-';
    const help = page.locator(`#r-${prefix}catchup .helpbtn`);
    const before = await page.locator(`#${prefix}catchup .on`).textContent();
    await help.focus(); await pad(0);
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(help).toBeFocused(); await pad(1);
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await expect(help).toBeFocused();
    await expect(page.locator(`#${prefix}catchup .on`)).toHaveText(before!);
    if (screen === 'tournament') await expect(page.locator('#t-rules-pop')).toBeVisible();
  });
}
