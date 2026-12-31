import { expect, test } from '@playwright/test';
import { COMPLETE_LANGS } from '../../src/i18n/registry';
import { openVerifiedFrame } from './verified-frame';

/** #3210: the Alerts tab and the offer of messages. */
test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

for (const locale of COMPLETE_LANGS) {
  test(`3210 five settings tabs fit at 320 px (${locale})`, async ({ page }) => {
    await openVerifiedFrame(page, 'settings-alerts', 'on', 'noon', { locale });
    const tabs = page.locator('#settings-tabs [role=tab]');
    await expect(tabs).toHaveCount(5);
    const row = (await page.locator('#settings-tabs').boundingBox())!;
    for (const tab of await tabs.all()) {
      const box = (await tab.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(row.x - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width + 1);
      expect(await tab.evaluate(b => b.scrollWidth <= b.clientWidth + 1)).toBe(true);
    }
    for (const target of await page.locator('#s-alerts button:visible:not(.helpbtn):not(.swt)').all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    expect(await page.locator('#m-settings').evaluate(card => card.scrollWidth <= card.clientWidth + 1)).toBe(true);
  });
  test(`3210 the offer fits at 320 px (${locale})`, async ({ page }) => {
    await openVerifiedFrame(page, 'push-offer', 'request', 'noon', { locale });
    for (const button of await page.locator('#push-offer button').all()) {
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(43.5);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
  });
}

for (const state of ['off', 'on', 'blocked', 'home-screen', 'home-screen-guest', 'in-app', 'unsupported', 'guest', 'unavailable', 'loading', 'tested', 'failed', 'dropped']) {
  test(`3210 Alerts tab state ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'settings-alerts', state);
  });
}
for (const state of ['waiting', 'request', 'done', 'later', 'refused', 'invite-over', 'room-gone']) {
  test(`3210 offer state ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'push-offer', state);
  });
}
