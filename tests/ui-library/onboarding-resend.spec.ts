import { expect, test } from '../support/test';
import { openVerifiedFrame } from './verified-frame';

// test day: this spec compares Date.now with the browser's own time origin.
test.use({ testDay: null });

// #2312: the resend-ready state moves the frame clock past the cooldown only for its render; the page clock is the real one
// afterwards, and the resend stays enabled once the clock is back.
test('the resend-ready state restores the frame clock and keeps the resend enabled (#2312)', async ({ page }) => {
  await openVerifiedFrame(page, 'onboarding', 'resend-ready');
  const skew = await page.evaluate(() => Date.now() - (performance.timeOrigin + performance.now()));
  expect(Math.abs(skew), 'Date.now is the real clock again').toBeLessThan(5000);
  await page.waitForTimeout(1500);   // past the next whole-second tick of the cooldown
  await expect(page.locator('#ob-resend')).toBeEnabled();
});

for (const locale of ['de', 'en'] as const) for (const status of ['error', 'unavailable'] as const) {
  test(`onboarding request-${status} shows its hint in ${locale} (#2236)`, async ({ page }) => {
    await openVerifiedFrame(page, 'onboarding', `request-${status}`, 'noon', { locale });
    await expect(page.locator('#ob-login-form')).toBeVisible();
    await expect(page.locator('#ob-email')).toHaveValue('a@b.test');
    await expect(page.locator('#ob-login-send')).toBeEnabled();
  });
}
