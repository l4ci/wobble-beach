import { expect, test, type Locator } from '@playwright/test';
import { PRESETS } from './presets';

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('300 existing player freely selects and saves the logo ball @desktop @mobile', async ({ page, isMobile }) => {
      const activate = (target: Locator) => isMobile ? target.tap() : target.click();
      await page.addInitScript(preset => {
        if (localStorage.getItem('bv.identities')) return; // retain the real save on reload
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      }, PRESETS.player);
      await page.goto('/dist/index.html');
      await activate(page.locator('#m-profile1'));
      const logo = page.locator('#pf-ball button[title="Wobble Beach"]');
      await expect(logo).toBeEnabled();
      await expect(page.locator('#pf-ball .chip.on')).toHaveAttribute('title', 'Beach Tricolor');
      await expect(logo).toHaveCSS('background-image', /data:image\/png/);
      const bounds = await logo.boundingBox();
      expect(bounds!.width).toBeGreaterThan(0);
      expect(bounds!.height).toBeGreaterThan(0);
      await activate(logo);
      await expect(logo).toHaveClass(/\bon\b/);
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].ball);
      await expect.poll(saved).toBe(14);
      await page.reload(); await activate(page.locator('#m-profile1'));
      await expect(page.locator('#pf-ball .chip.on')).toHaveAttribute('title', 'Wobble Beach');
      await activate(page.locator('#pf-back')); await activate(page.locator('#m-playbig')); await activate(page.locator('.modebtn[data-mode="bot"]'));
      await expect(page.locator('#c-ball .chip.on')).toHaveAttribute('title', 'Wobble Beach');
    });
  });
}
