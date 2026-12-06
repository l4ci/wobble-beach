import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('openCase rejects an unknown case instead of accepting the catalog fallback', async ({ page }) => {
  await expect(openCase(page, 'misspelled-case')).rejects.toThrow(/case misspelled-case/);
});

test('openCase waits for all catalog cells to render and checks the selected case', async ({ page }) => {
  await openCase(page, 'foundation-buttons');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('#case-list [aria-current="page"]')).toHaveAttribute('data-case-id', 'foundation-buttons');
});

test('openCase rejects an unknown direct frame with its boot error', async ({ page }) => {
  await expect(openCase(page, 'misspelled-case', { frame: true })).rejects.toThrow(/Unknown catalog case/);
});

test('openCase waits for direct frame state actions to finish', async ({ page }) => {
  await openCase(page, 'fullscreen-offer', { frame: true, query: 'state=declined&verify=on&locale=en' });
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-fullscreen-shown', '1');
});


test('openCase rejects a different loaded case after navigation redirects', async ({ page }) => {
  await page.route('**/tools/ui-library/index.html?case=chips-basic', route => route.fulfill({
    status: 302,
    headers: { location: '/tools/ui-library/index.html?case=settings-default' },
    body: '',
  }));
  await expect(openCase(page, 'chips-basic')).rejects.toThrow(/case chips-basic/);
});
