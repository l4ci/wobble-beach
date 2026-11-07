import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';

async function boot(page: Page, cloud: boolean) {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${cloud ? 'dist-cloud' : 'dist'}/index.html`);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
}

for (const locale of ['de-DE', 'en-US'] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test('Account dock opens directly and tracks confirmation/logout in normal and purist mode @desktop @mobile', async ({ page }, info) => {
      let signedIn = false;
      const session = { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' };
      await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/account/confirm') { signedIn = true; return route.fulfill({ json: session }); }
        if (path === '/api/account/logout') { signedIn = false; return route.fulfill({ status: 204 }); }
        if (path === '/api/account') return route.fulfill({ status: signedIn ? 200 : 401, json: signedIn ? session : {} });
        return route.fulfill({ status: 503, json: {} });
      });
      await boot(page, true);
      const button = page.locator('#m-account1');
      const label = locale === 'de-DE' ? 'Konto' : 'Account';
      const guestLabel = `${label} · ${locale === 'de-DE' ? 'nicht angemeldet' : 'not logged in'}`;
      const loggedInLabel = `${label} · ${locale === 'de-DE' ? 'angemeldet' : 'logged in'}`;
      await expect(button).toBeVisible();
      await expect(page.locator('#m-ach1 + #m-account1')).toHaveCount(1);
      await expect(button).toHaveAttribute('title', label);
      await expect(button).toHaveAttribute('aria-label', guestLabel);
      await expect(button).toHaveClass(/account-signed-out/);
      await expect(button.locator('svg')).toHaveCount(1);
      await page.screenshot({ path: info.outputPath('account-dock-guest.png') });
      if (info.project.use.hasTouch) await button.tap(); else await button.click();
      await expect(page.locator('#m-account')).toBeVisible();
      await page.click('#account-back');
      await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
      await page.click('#settings-button');
      await expect(page.locator('#m-settings-account')).toHaveCount(0);
      await page.locator('#c-purist .chip').nth(1).click();
      await page.click('#m-settings-back');
      await expect(button).toBeVisible();
      await expect(button).not.toHaveClass(/account-signed-out/);
      await expect(button).toHaveAttribute('aria-label', guestLabel);
      expect(await button.evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
      // A fragment-only confirmation changes the existing page's session.
      await page.evaluate(() => { location.hash = 'account-token=test-link'; });
      await expect(page.locator('#account-confirm')).toBeVisible();
      await page.click('#account-confirm');
      // Assert while Account is still open, before Back can trigger a menu render.
      await expect(button).toHaveClass(/account-signed-in/);
      await expect(button).toHaveAttribute('aria-label', loggedInLabel);
      expect(await button.evaluate(el => getComputedStyle(el, '::after').content)).not.toBe('none');
      await page.click('#account-back');
      await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
      await page.screenshot({ path: info.outputPath('account-dock-signed-in-purist.png') });
      await button.click();
      await page.click('#account-logout');
      await expect(button).not.toHaveClass(/account-signed-in|account-signed-out/);
      await expect(button).toHaveAttribute('aria-label', guestLabel);
      await page.click('#account-back');
      await page.click('#settings-button');
      await page.locator('#c-purist .chip').first().click();
      await page.click('#m-settings-back');
      await expect(button).toHaveClass(/account-signed-out/);
    });
  });
}

test('disabled accounts occupy no dock space @desktop @mobile', async ({ page }) => {
  await boot(page, false);
  const button = page.locator('#m-account1');
  await expect(button).toHaveCount(1);
  await expect(button).toBeHidden();
  const boxes = () => page.locator('#m-step1 .dock button:visible').evaluateAll(elements => elements.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { id: el.id, x, y, width, height };
  }));
  const before = await boxes();
  await button.evaluate(el => el.remove());
  expect(await boxes()).toEqual(before);
});
