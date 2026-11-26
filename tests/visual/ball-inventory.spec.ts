import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

for (const locale of ['de-DE', 'en-US']) for (const viewport of ['desktop', 'mobile']) {
  test(`273 ball ownership and insufficient funds ${locale} @${viewport}`, async ({ page }) => {
    await page.addInitScript(({ preset, locale }) => {
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      const profiles = JSON.parse(localStorage.getItem('bv.profiles')!);
      profiles[0].ball = 'random'; profiles[0].stats = { gold: 30, goldEarned: 30 };
      localStorage.setItem('bv.profiles', JSON.stringify(profiles));
      const settings = JSON.parse(localStorage.getItem('bv.settings')!);
      settings.lang = locale === 'de-DE' ? 'de' : 'en';
      localStorage.setItem('bv.settings', JSON.stringify(settings));
    }, { preset: PRESETS.playerGold, locale });
    await page.goto('/dist/index.html');
    const act = async (selector: string) => {
      const button = page.locator(selector); await button.scrollIntoViewIfNeeded();
      if (viewport === 'mobile') await button.tap(); else await button.click();
    };
    await expect(page.locator('#m-shop1')).toBeVisible();   // active profile (#1061)
    await act('#m-inv1'); await act('[data-chip="ball"]');
    await expect(page.locator('#inv-grid .inv-main')).toHaveCount(23);   // Random + 22 balls; seasonal balls are hidden until owned (#577, #674, #1056, #1236, #1273)
    await expect(page.locator('.inv-main[data-part="ball:logo"]')).toHaveAttribute('aria-pressed', 'true');
    const before = await page.evaluate(() => localStorage.getItem('bv.identities'));
    await act('.inv-main[data-part="ball:white"]');
    await expect(page.locator('#inv-buybar')).toBeVisible();
    await expect(page.locator('#inv-buy-price')).toContainText('40');
    await expect(page.locator('#inv-buy')).toBeDisabled();
    await expect(page.locator('#inv-gold')).toHaveText('30');
    expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
    await act('#inv-no');
    await expect(page.locator('.inv-main[data-part="ball:logo"]')).toHaveAttribute('aria-pressed', 'true');
    await act('#inv-back');
    await page.reload();
    await act('#m-inv1'); await act('[data-chip="ball"]');
    await expect(page.locator('#inv-gold')).toHaveText('30');
    await expect(page.locator('.inv-main[data-part="ball:white"]')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.locator('#inv-grid').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await act('#inv-back'); await act('#m-profile1');
    await expect(page.locator('#pf-ball')).toHaveCount(0);
  });
}
