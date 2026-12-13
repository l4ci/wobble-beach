import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

for (const viewport of ['1280x800', '390x844']) {
  test(`Polish referral reward uses the many form at ${viewport}`, async ({ page }) => {
    const frame = await openCase(page, 'profile-invite-toast', {
      query: `view=whole&locale=pl&viewport=${viewport}&verify=off`,
    });
    const toast = frame.locator('#toast.show .achtoast');
    await expect(toast.locator('.ts')).toHaveText('5 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.');
    expect(await toast.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && element.scrollWidth <= element.clientWidth;
    })).toBe(true);
    await frame.locator('body').screenshot({ path: test.info().outputPath(`polish-referral-${viewport}.png`) });
    await toast.click();
    await expect(frame.locator('#pf-tab-invite')).toHaveAttribute('aria-selected', 'true');
  });
}
