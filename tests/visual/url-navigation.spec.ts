import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function boot(page: Page, hash = '', lang = 'de') {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto(`/dist/${lang}/index.html${hash}`);
  await finishAnimations(page);
}

test('URL navigation tracer: direct settings, language and browser Back @desktop', async ({ page }) => {
  // This unchanged existing entry is intentionally used to prove the non-root harness remains reloadable.
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto('/dist/index.html#/settings');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await expect(page).toHaveURL(/\/dist\/index.html#\/settings$/);
  await page.reload();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.click('#m-settings-back');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.click('#settings-button');
  await expect(page).toHaveURL(/#\/settings$/);
  await page.goBack();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.goForward();
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
});

test('URL navigation tracer: localized entries retain destination when selecting language @desktop', async ({ page }) => {
  await boot(page, '#/settings', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  // index.html entry paths stay stable through selector changes and reload.
  await page.locator('#c-lang .chip', { hasText: 'Deutsch' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page).toHaveURL(/\/dist\/en\/index.html#\/settings$/);
  await page.goto('/dist/en/#/settings');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('#c-lang .chip', { hasText: 'Deutsch' }).click();
  await expect(page).toHaveURL(/\/dist\/de\/#\/settings$/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
});
