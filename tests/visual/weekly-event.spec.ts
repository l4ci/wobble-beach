import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';
import { decodeSettings, defaultSettings } from '../../src/storage/settings-codec';
import { collectPageErrors } from '../support/page-errors';

// The popup says the end in local time; one hour ahead of UTC, so a UTC time would show (#2822).
test.use({ timezoneId: 'Europe/Berlin' });

async function boot(page: Page) {
  await page.clock.setFixedTime(new Date('2026-11-15T23:59:59Z'));
  await seedPage(page, { preset: PRESETS.player });
  // A pre-event server cannot acknowledge the probe. It must remain a visible failure.
  await page.routeWebSocket('**/api/signal', socket => {
    socket.onMessage(() => socket.send(JSON.stringify({ t: 'error', code: 'bad-request' })));
  });
  await page.goto('/dist/en/index.html?wbdebug=1#/play');
  await expect(page.locator('#weekly-event-toggle')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
}

// Settings, URL and match start do not depend on the viewport or touch, so this runs in the desktop projects only (#2768).
for (const level of [0, 1, 2]) test(`weekly event bot launch level ${level} uses the actual mode entry @desktop`, async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page);
  const settings = await page.evaluate(() => localStorage.getItem('bv.settings'));
  await page.click('#weekly-event-toggle');
  await expect(page.locator('[data-event-status]')).toContainText('server update required');
  await expect(page.locator('#weekly-event-quick')).toBeDisabled();
  await page.locator(`.event-body .chip[value="${level}"]`).click();
  expect(await page.evaluate(() => localStorage.getItem('bv.settings'))).toBe(settings);
  await page.click('#weekly-event-bot');
  await expect(page).toHaveURL(/#\/match\/bot$/);
  await expect.poll(() => page.evaluate(() => window.__wbDebug?.online.world().phase)).toMatch(/countdown|serve|play/);
  const before = decodeSettings(settings, defaultSettings());
  // Compared decoded: the stored form leaves out defaults the codec omits (undefined fields such as viewZoom)
  await expect.poll(async () => decodeSettings(await page.evaluate(() => localStorage.getItem('bv.settings')), defaultSettings())).toEqual({
    ...before, playCounts: { ...before.playCounts, event: 1 }, lastPlayedMode: 'event',
  });
  await page.click('#menubtn');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await page.clock.setFixedTime(new Date('2026-11-16T00:00:00Z'));
  await page.click('#p-resume');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page).toHaveURL(/#\/match\/bot$/);
  expect(errors).toEqual([]);
});

// #1763: the popup let no key reach the window, so the arrow keys never moved its focus (the rules popup did).
test('arrow keys move the focus inside the open weekly event popup @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#weekly-event-toggle');
  await expect(page.locator('#weekly-event-close')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#weekly-event-close'), 'ArrowDown leaves the close button').not.toBeFocused();
  expect(await page.evaluate(() => !!document.activeElement?.closest('#weekly-event-details')), 'focus stays in the popup').toBe(true);
});

test('weekly event refreshes the displayed rules on foreground after Monday UTC @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.click('#weekly-event-toggle');
  const previous = await page.locator('#weekly-event-toggle [data-event-name]').textContent();
  // #1439: the banner shows the short countdown; the title chip keeps the sentence.
  await expect(page.locator('[data-event-countdown]')).toHaveText('1 min');
  await page.clock.setFixedTime(new Date('2026-11-16T00:00:00Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#weekly-event-toggle [data-event-name]')).not.toHaveText(previous!);
  await expect(page.locator('[data-event-status]')).toContainText('event has changed');
  await expect(page.locator('[data-event-format]')).toContainText('1 set to 15');
  await expect(page.locator('[data-event-ends]')).toHaveText(/^Ends Monday, November 23 at 1:00\sAM$/);
  await expect(page.locator('#weekly-event-quick')).toBeDisabled();
});
