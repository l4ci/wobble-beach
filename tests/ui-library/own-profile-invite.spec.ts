import { expect, test } from '../support/test';
import { LANGS, loadLang, loadLateTexts, setLang, t } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

for (const locale of LANGS) {
  test(`2372 3180 the Invite tab translates and fits a narrow card (${locale})`, async ({ page }) => {
    await loadLang(locale); setLang(locale); await loadLateTexts();
    await page.setViewportSize({ width: 320, height: 900 });
    await openVerifiedFrame(page, 'profile-invite', 'link', 'noon', { locale });
    await expect(page.locator('#fr-ref-intro')).toHaveText(t('referral.intro'));
    // Share shows only where the device can share, so the headless frame may not have it.
    for (const [id, name] of [['#fr-ref-copy', t('online.status.copy')], ['#fr-ref-qr-open', t('online.qr.title')]] as const) {
      const button = page.locator(id);
      await expect(button).toBeVisible();
      await expect(button).toHaveAccessibleName(name);
      expect(await button.evaluate(el => {
        const box = el.getBoundingClientRect(), row = el.parentElement!.getBoundingClientRect();
        return box.left >= row.left && box.right <= row.right && box.bottom <= row.bottom && el.scrollWidth <= el.clientWidth;
      }), `${id}: the translated button fits the action row`).toBe(true);
    }
  });
}
