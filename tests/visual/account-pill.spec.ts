import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { sessionJson, stubApi } from '../support/cloud-api';

async function boot(page: Page, cloud: boolean) {
  await seedPage(page, { preset: PRESETS.player });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${cloud ? 'dist-cloud' : 'dist'}/index.html`);
  await expectBooted(page);
}

/** The pill opens the Settings tab; Back from the Konto tab first returns to it, the second Back closes the profile. */
async function closeProfile(page: Page) {
  await page.click('#pf-back');
  await expect(page.locator('#pf-account')).toBeHidden();
  if (await page.locator('#m-profile').isVisible()) await page.click('#pf-back');
  if (await page.locator('#m-me').isVisible()) await page.click('#me-back');   // opened through the own card (#2325 T4)
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
}

/** Tiles of the bottom bar that are shown, left and right of Play (a tile hidden by `hidden` or by inline display none does not count). */
async function visibleTiles(page: Page) {
  return page.evaluate(() => {
    const shown = (side: Element | undefined) => [...(side?.querySelectorAll('button') ?? [])].filter(b => (b as HTMLElement).offsetParent !== null).length;
    const sides = document.querySelectorAll('#m-step1 nav.home-nav .home-nav-side');
    return { left: shown(sides[0]), right: shown(sides[1]) };
  });
}

for (const locale of ['de-DE', 'en-US'] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test('Account state badge on the profile pill tracks confirmation/logout in normal and purist mode @desktop @mobile', async ({ page }, info) => {
      let signedIn = false;
      const session = sessionJson();
      await stubApi(page, { session: () => signedIn ? session : null, rest: 503, answer: (route, path) => {
        if (path === '/api/account/confirm') { signedIn = true; return route.fulfill({ json: session }); }
        if (path === '/api/account/logout') { signedIn = false; return route.fulfill({ status: 204 }); }
        return undefined;
      } });
      await boot(page, true);
      const button = page.locator('#m-profile1');
      const guestSuffix = locale === 'de-DE' ? 'nicht angemeldet' : 'not logged in';
      const loggedInSuffix = locale === 'de-DE' ? 'angemeldet' : 'logged in';
      const guestLabel = new RegExp(` · ${guestSuffix}$`), loggedInLabel = new RegExp(` · ${loggedInSuffix}$`);
      await expect(page.locator('#m-account1')).toHaveCount(0);
      // The Friends tile sits after the wardrobe for a signed-out player too (#2542), at the signed-in place; Replays sits in the top-right rail.
      await expect(page.locator('#m-step1 nav.home-nav .home-nav-side:first-child > #m-inv1:first-child + #m-friends1:not([hidden]):last-child')).toBeVisible();
      await expect(page.locator('#m-friends1-badge:not([hidden]), #m-friends1-online:not([hidden])')).toHaveCount(0);
      expect(await visibleTiles(page)).toEqual({ left: 2, right: 2 });
      await expect(page.locator('#m-step1 nav.home-nav #m-ach1')).toBeVisible();
      await expect(page.locator('#m-step1 .home-rail > #m-news-icon + #m-replays1')).toBeVisible();
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('aria-label', /^.+ · .+ · /);
      await expect(button).toHaveAttribute('aria-label', guestLabel);
      await expect(button).toHaveClass(/account-signed-out/);
      await page.screenshot({ path: info.outputPath('account-pill-guest.png') });
      if (info.project.use.hasTouch) await button.tap(); else await button.click();
      await page.click('#me-edit');
      await page.click('#pf-tab-account');
      await expect(page.locator('#pf-account')).toBeVisible();
      await closeProfile(page);
      await page.click('#settings-button');
      await expect(page.locator('#m-settings-account')).toHaveCount(0);
      await page.locator('#c-purist .swt').click();
      await page.click('#m-settings-back');
      await expect(button).toBeVisible();
      await expect(button).not.toHaveClass(/account-signed-out/);
      // Purist (#2542, AC-10): the wardrobe and Achievements are gone; the Friends tile stays and is the only tile left of Play.
      await expect(page.locator('#m-friends1')).toBeVisible();
      expect(await visibleTiles(page)).toEqual({ left: 1, right: 0 });
      await expect(button).toHaveAttribute('aria-label', guestLabel);
      expect(await button.evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
      // A fragment-only confirmation changes the existing page's session.
      await page.evaluate(() => { location.hash = 'account-token=test-link'; });
      await expect(page.locator('[data-action="confirm"]')).toBeVisible();
      await page.click('[data-action="confirm"]');
      // Assert while Account is still open, before Back can trigger a menu render.
      await expect(button).toHaveClass(/account-signed-in/);
      await expect(button).toHaveAttribute('aria-label', loggedInLabel);
      expect(await button.evaluate(el => getComputedStyle(el, '::after').content)).not.toBe('none');
      await closeProfile(page);
      await page.screenshot({ path: info.outputPath('account-pill-signed-in-purist.png') });
      await button.click();
      await page.click('#me-edit');
      await page.click('#pf-tab-account');
      await page.click('#account-logout');
      await expect(button).not.toHaveClass(/account-signed-in|account-signed-out/);
      await expect(button).toHaveAttribute('aria-label', guestLabel);
      await closeProfile(page);
      await page.click('#settings-button');
      await page.locator('#c-purist .swt').click();
      await page.click('#m-settings-back');
      await expect(button).toHaveClass(/account-signed-out/);
    });
  });
}

test('trophy opens the stats screen and disabled accounts leave the pill plain @desktop @mobile', async ({ page }) => {
  await boot(page, false);
  const pill = page.locator('#m-profile1');
  await expect(pill).not.toHaveClass(/account-signed-/);
  await expect(pill).toHaveAttribute('aria-label', /^[^·]+( · [^·]+)?$/);
  expect(await pill.evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
  await page.click('#m-ach1');
  await expect(page.locator('#m-stats')).toBeVisible();
});
