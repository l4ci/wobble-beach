import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test.describe.configure({ mode: 'parallel' });

// #2234: every screen that rebuilds its controls after a pick keeps focus on the picked option by one rule (keepControlFocus).
// Radio rows pick an off chip, which turns on; the Settings graphics row toggles, so an on chip turns off.
const screens = [
  ['match setup', 'setup-bot', 'regular-rules', '#c-sets', true],
  ['settings', 'settings-default', 'tab-display', '#c-fx', false],
  ['tournament setup', 'tournament-setup', 'rules-standard', '#t-speed', true],
  ['online lobby', 'online-lobby', 'default', '#ol-speed', true],
] as const;

for (const [screen, id, state, host, turnsOn] of screens) for (const key of ['Enter', 'Space'] as const) {
  test(`${screen}: ${key} on a chip keeps focus on that chip`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    const chip = page.locator(turnsOn ? `${host} .strip-opt[aria-pressed=false]` : `${host} .chip.on:not(:disabled)`).first();
    const index = await chip.evaluate(b => [...b.parentElement!.querySelectorAll('button')].indexOf(b as HTMLButtonElement));
    await chip.focus(); await page.keyboard.press(key);
    const picked = page.locator(`${host} button`).nth(index);
    if (turnsOn) await expect(picked).toHaveAttribute('aria-pressed', 'true'); else await expect(picked).not.toHaveClass(/\bon\b/);
    await expect(picked).toBeFocused();
  });
}
