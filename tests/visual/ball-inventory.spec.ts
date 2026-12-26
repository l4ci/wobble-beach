import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { expect, test } from '@playwright/test';
import { PRESETS, unlockedWardrobe } from './presets';
import { DEFAULT_BALL } from '../../src/data/balls';
import { editProfiles } from './seed-save';

for (const locale of ['de-DE', 'en-US']) for (const viewport of ['desktop', 'mobile']) {
  test(`273 ball ownership and insufficient funds ${locale} @${viewport}`, async ({ page }) => {
    const preset = editProfiles(unlockedWardrobe(PRESETS.playerGold), p => ({
      ...p, stats: { ...(p.stats as object), gold: 30, goldEarned: 30 },
      // This spec starts with only the default ball: it owns no other and wears the logo ball.
      ball: DEFAULT_BALL, inventory: (p.inventory as string[]).filter(id => !id.startsWith('ball:') || id === DEFAULT_BALL),
    }));
    await seedPage(page, { preset }, ({ locale }) => {
      const settings = JSON.parse(localStorage.getItem('bv.settings')!);
      settings.lang = locale === 'de-DE' ? 'de' : 'en';
      localStorage.setItem('bv.settings', JSON.stringify(settings));
    }, { locale });
    await page.goto('/dist/index.html');
    await settleHome(page);
    const act = async (selector: string) => {
      const button = page.locator(selector); await button.scrollIntoViewIfNeeded();
      if (viewport === 'mobile') await button.tap(); else await button.click();
    };
    await act('#m-inv1'); await act('[data-chip="ball"]');
    await expect(page.locator('#inv-grid .inv-main')).toHaveCount(25);   // Random + 24 balls; seasonal balls are hidden until owned (#577, #674, #1056, #1236, #1273)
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
    await settleHome(page);
    await act('#m-inv1'); await act('[data-chip="ball"]');
    await expect(page.locator('#inv-gold')).toHaveText('30');
    await expect(page.locator('.inv-main[data-part="ball:white"]')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.locator('#inv-grid').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await act('#inv-back'); await act('#m-profile1'); await act('#pm-me'); await act('#me-edit');
    await expect(page.locator('#pf-ball')).toHaveCount(0);
  });
}
