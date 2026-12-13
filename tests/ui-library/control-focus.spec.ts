import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test.describe.configure({ mode: 'parallel' });

// #2234: every screen that rebuilds its controls after a pick keeps focus on the picked chip by one rule (keepControlFocus).
const screens = [
  ['match setup', 'setup-bot', 'regular-rules', '#c-sets'],
  ['settings', 'settings-default', 'tab-display', '#c-fx'],
  ['tournament setup', 'tournament-setup', 'rules-standard', '#t-speed'],
  ['online lobby', 'online-lobby', 'default', '#ol-speed'],
] as const;

for (const [screen, id, state, host] of screens) {
  test(`${screen}: Enter on a chip keeps focus on that chip`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    const chip = page.locator(`${host} .chip:not(.on):not(:disabled)`).first();
    const index = await chip.evaluate(b => [...b.parentElement!.querySelectorAll('button')].indexOf(b as HTMLButtonElement));
    await chip.focus(); await page.keyboard.press('Enter');
    const picked = page.locator(`${host} button`).nth(index);
    await expect(picked).toHaveClass(/\bon\b/);
    await expect(picked).toBeFocused();
  });
}
