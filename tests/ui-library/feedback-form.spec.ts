import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

const open = (page: Page, state: string, locale = 'en'): Promise<void> => openVerifiedFrame(page, 'feedback-form', state, 'noon', { locale });

// #3096: the longest language must fit, too.
for (const [width, height] of [[1280, 800], [393, 852], [844, 390], [320, 568]] as const) {
  test(`feedback form: nothing is cut sideways at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    for (const locale of LANGS) for (const state of ['as-account', 'bug', 'signed-out']) {
      await open(page, state, locale);
      const cut = await page.locator('#m-feedback').evaluate(card => [...card.querySelectorAll<HTMLElement>('*')].filter(el => {
        const box = card.getBoundingClientRect(), r = el.getBoundingClientRect();
        return r.width > 0 && !el.closest('svg, .pclose') && (r.left < box.left - 1 || r.right > box.right + 1 || el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0);
      }).map(el => el.id || el.className || el.textContent));
      expect(cut, `${locale} ${state}`).toEqual([]);
    }
  });
}

test('feedback form: Tab goes from the tabs over the faces and the text to the sender and Send', async ({ page }) => {
  await open(page, 'as-account');
  await page.locator('#fb-tab-feedback').focus();
  const order: string[] = [];
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent!));
  }
  expect(order).toEqual(['fb-rate-1', 'fb-rate-2', 'fb-rate-3', 'fb-rate-4', 'fb-rate-5', 'fb-text', 'Anonymous', 'Sunny', 'fb-send']);
});

test('feedback form: the choice of the sender keeps the focus, and the thanks takes it', async ({ page }) => {
  await open(page, 'sent');
  await expect(page.locator('#fb-done')).toBeFocused();
  await open(page, 'as-account');
  await page.getByRole('button', { name: 'Anonymous' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Anonymous' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Anonymous' })).toHaveAttribute('aria-pressed', 'true');
});
