import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

const shown = (page: Page, selector: string) => expect(page.locator(selector)).toHaveJSProperty('hidden', false);
const COPY = {
  'de-DE': { title: 'Ball im Aus!', back: 'Zurück ans Netz' },
  'en-US': { title: 'Ball out of bounds!', back: 'Back to the net' },
} as const;

for (const locale of ['de-DE', 'en-US'] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(preset => {
        if (localStorage.getItem('bv.identities')) return;
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      }, PRESETS.player);
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('unknown hash route shows the 404 screen with a way home @desktop @mobile', async ({ page }) => {
      await page.goto('/dist/index.html#/foo');
      await shown(page, '#m-notfound');
      await expect(page.locator('#m-notfound h3')).toHaveText(COPY[locale].title);
      await expect(page.locator('#m-notfound-back')).toHaveText(COPY[locale].back);
      await expect(page.locator('#m-notfound-back')).toBeVisible();
      expect(await page.evaluate(() => location.hash), 'address bar keeps the unknown route').toBe('#/foo');
      await page.click('#m-notfound-back');
      await shown(page, '#m-step1');
      await expect(page.locator('#m-notfound')).toBeHidden();
    });

    test('the 0 is a real logo ball that spins on click, and the logo ball stays unique @desktop', async ({ page }) => {
      await page.goto('/dist/index.html#/foo');
      await expectBooted(page, '#m-notfound');
      const ball = page.locator('#m-notfound .logo-ball');
      await expect(ball).toBeVisible();
      await expect(ball.locator('svg.core')).toHaveCount(1);
      await expect(page.locator('#m-logo-ball')).toHaveCount(1);   // the menu logo keeps its own id
      await ball.click();
      await expect.poll(() => ball.locator('.spin').evaluate(e => (e as HTMLElement).style.transform)).toMatch(/rotate\(/);
    });

    test('Esc leaves the 404 screen for the home screen @desktop', async ({ page }) => {
      await page.goto('/dist/index.html#/foo');
      await expectBooted(page, '#m-notfound');
      await page.keyboard.press('Escape');
      await shown(page, '#m-step1');
    });
  });
}
