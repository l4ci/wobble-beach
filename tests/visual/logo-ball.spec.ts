import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('300 existing player freely selects and saves the logo ball @desktop @mobile', async ({ page }) => {
      await page.addInitScript(preset => {
        if (localStorage.getItem('bv.identities')) return; // retain the real save on reload
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      }, PRESETS.player);
      await page.goto('/dist/index.html');
      await page.click('#m-profile1');
      const logo = page.locator('#pf-ball button[title="Wobble Beach"]');
      await expect(logo).toBeEnabled();
      await expect(page.locator('#pf-ball .chip.on')).toHaveAttribute('title', 'Beach Tricolor');
      await expect(logo).toHaveCSS('background-image', /data:image\/png/);
      const bounds = await logo.boundingBox();
      expect(bounds!.width).toBeGreaterThan(0);
      expect(bounds!.height).toBeGreaterThan(0);
      await logo.click();
      await expect(logo).toHaveClass(/\bon\b/);
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0].ball);
      await expect.poll(saved).toBe(14);
      await page.reload(); await page.click('#m-profile1');
      await expect(page.locator('#pf-ball .chip.on')).toHaveAttribute('title', 'Wobble Beach');
      await page.click('#pf-back'); await page.click('#m-playbig'); await page.click('.modebtn[data-mode="bot"]');
      await expect(page.locator('#c-ball .chip.on')).toHaveAttribute('title', 'Wobble Beach');
    });
  });
}
