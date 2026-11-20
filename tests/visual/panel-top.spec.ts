import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

test.use({ locale: 'de-DE' });

// Both projects run: the 72px rule matters most on a phone, where a tall panel fills the screen. On desktop a short centred panel
// clears the top room even if the rule regressed, so the desktop run only guards the opening path, not the rule.
// #1112: the panel's close X sits 12px above the panel. While the shared app controls (menu button) are on screen the
// panel keeps 72px of top room, so the X clears them and stays clickable.
test('settings opened from a pause leave the close X clear of the menu button @desktop @mobile', async ({ page }) => {
  await page.addInitScript(preset => { localStorage.clear(); for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v as string); }, PRESETS.player);
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page);
  await page.click('.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.click('#menubtn');
  await page.click('#p-settings');
  await expect(page.locator('#m-settings')).toBeVisible();
  // The panel opens with a 200 ms lift and scale (#1116); read the settled box.
  await page.evaluate(() => Promise.allSettled(document.getElementById('cardwrap')!.getAnimations().map(a => a.finished)));
  const facts = await page.evaluate(() => {
    const x = document.getElementById('m-settings-back')!.getBoundingClientRect(), menu = document.getElementById('menubtn')!.getBoundingClientRect();
    const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
    return { panelTop: document.getElementById('cardwrap')!.getBoundingClientRect().top, xTop: x.top, menuBottom: menu.bottom, hit: hit?.id };
  });
  expect(facts.panelTop, '72px of room above the panel').toBeGreaterThanOrEqual(72);
  expect(facts.xTop, 'the X starts below the menu button').toBeGreaterThanOrEqual(facts.menuBottom);
  expect(facts.hit, 'the X receives the pointer').toBe('m-settings-back');
});
