import { expect, test } from '@playwright/test';
import { LANGS, loadLang, setLang, t } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

for (const locale of LANGS) {
  test(`2372 own-profile Invite friends translates and fits a narrow card (${locale})`, async ({ page }) => {
    await loadLang(locale); setLang(locale);
    await page.setViewportSize({ width: 320, height: 900 });
    await openVerifiedFrame(page, 'own-profile', 'public', 'noon', { locale });
    const invite = page.locator('#me-invite');
    await expect(invite).toBeVisible();
    await expect(invite).toHaveAccessibleName(t('referral.tab'));
    expect(await invite.evaluate(el => {
      const box = el.getBoundingClientRect(), row = el.parentElement!.getBoundingClientRect();
      return box.left >= row.left && box.right <= row.right && box.bottom <= row.bottom && el.scrollWidth <= el.clientWidth;
    }), 'the translated button fits the wrapping action row').toBe(true);
  });
}
