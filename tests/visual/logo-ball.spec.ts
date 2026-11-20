import { expect, test, type Locator } from '@playwright/test';
import { PRESETS } from './presets';

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('300 existing player freely selects and saves the logo ball @desktop @mobile', async ({ page, isMobile }) => {
      const activate = async (target: Locator) => { await target.scrollIntoViewIfNeeded(); return isMobile ? target.tap() : target.click(); };
      await page.addInitScript(preset => {
        if (localStorage.getItem('bv.identities')) return; // retain the real save on reload
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      }, PRESETS.player);
      await page.goto('/dist/index.html');
      await activate(page.locator('#m-inv1')); await activate(page.locator('[data-chip="ball"]'));
      const logo = page.locator('.inv-main[data-part="ball:logo"]');
      await expect(logo).toBeEnabled();
      await expect(page.locator('.inv-main[data-part="ball:beach"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(logo.locator('img')).toHaveAttribute('src', /data:image\/png/);
      const bounds = await logo.boundingBox();
      expect(bounds!.width).toBeGreaterThan(0);
      expect(bounds!.height).toBeGreaterThan(0);
      await activate(logo);
      await activate(page.locator('#inv-buy'));   // selecting only previews; Equip wears it (#1237)
      await expect(logo).toHaveAttribute('aria-pressed', 'true');
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].ball);
      await expect.poll(saved).toBe('ball:logo');
      await page.reload();
      await expect(page.locator('#m-inventory')).toBeVisible();
      await expect(page).toHaveURL(/#\/inventory$/);
      await activate(page.locator('[data-chip="ball"]'));
      await expect(logo).toHaveAttribute('aria-pressed', 'true');
      await activate(page.locator('#inv-back')); await activate(page.locator('#m-playbig')); await activate(page.locator('.modebtn[data-mode="bot"]'));
      await expect(page.locator('#c-ball')).toHaveCount(0);
    });
  });
}
