import { expect, test, type Page } from '@playwright/test';
import type { StateVerification } from '../../tools/ui-library/types';

async function open(page: Page, id: string, state: string, locale = 'en', verify = true): Promise<void> {
  await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source === window && event.data?.channel === 'wb-ui-library' && (event.data.type === 'rendered' || event.data.type === 'error')) Reflect.set(window, '__rendered', event.data);
  }));
  await page.goto(`/tools/ui-library/frame.html?case=${id}&state=${state}&locale=${locale}&verify=${verify ? 'on' : 'off'}`);
  // The frame boots by importing the unbundled Vite graph; under machine load that alone can pass 5 s. Wait for
  // the boot within the test timeout, and fail at once with the frame's own error if it reports one.
  const booted = await page.waitForFunction(() => Reflect.get(window, '__rendered'), undefined, { timeout: 0 }).then(handle => handle.jsonValue() as Promise<{ type: string; error?: string }>);
  expect(booted.error, 'frame boot error').toBeUndefined();
  expect(booted.type).toBe('rendered');
  if (verify) expect(await page.evaluate(() => Reflect.get(window, '__rendered').verification as StateVerification[])).toEqual([{ state, status: 'pass', failures: [] }]);
}

test('fullscreen Display control follows requests and external browser exit', async ({ page }) => {
  await open(page, 'settings-fullscreen', 'supported', 'en', false);
  const control = page.locator('#c-fullscreen [role=switch]');
  await expect(control).toBeVisible();
  await expect(control).toHaveAccessibleName('Fullscreen');
  await expect(control).toHaveAttribute('aria-checked', 'false');
  await control.click();
  await expect(control).toHaveAttribute('aria-checked', 'true');
  await control.click();
  await expect(control).toHaveAttribute('aria-checked', 'false');
  await control.click();
  await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-exit')));
  await expect(control).toHaveAttribute('aria-checked', 'false');
});

for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']) {
  for (const state of ['supported', 'active', 'unsupported']) test(`fullscreen settings ${state} verifies in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'settings-fullscreen', state, locale);
    if (state !== 'unsupported') await expect(page.locator('#c-fullscreen [role=switch]')).toBeVisible();
    if (state === 'unsupported') {
      await expect(page.locator('#fullscreen-home-hint')).toBeVisible();
      if (locale === 'en' || locale === 'de') await page.screenshot({ path: test.info().outputPath(`settings-home-hint-${locale}-review.png`) });
    }
    if (locale === 'en' && state === 'supported') await page.screenshot({ path: test.info().outputPath('settings-fullscreen-review.png') });
  });
  for (const state of ['shown', 'accepted', 'declined', 'unsupported', 'active']) test(`fullscreen offer ${state} verifies in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, 'fullscreen-offer', state, locale);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (state === 'active') {
      await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
      expect(await page.locator('html').getAttribute('data-fullscreen-shown')).toBe('0');
      expect(await page.locator('html').getAttribute('data-fullscreen-requests')).toBe('0');
    }
    if (state === 'shown' || state === 'unsupported') {
      const box = (await page.locator('#fullscreen-offer').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320); expect(box.y + box.height).toBeLessThanOrEqual(568);
      if (locale === 'en' && state === 'shown') await page.screenshot({ path: test.info().outputPath('fullscreen-offer-review.png') });
      if ((locale === 'en' || locale === 'de') && state === 'unsupported') await page.screenshot({ path: test.info().outputPath(`fullscreen-home-hint-${locale}-review.png`) });
    }
  });
}

test('fullscreen offer initially focuses No; Escape declines and it never reopens', async ({ page }) => {
  await open(page, 'fullscreen-offer', 'shown', 'en', false);
  await expect(page.getByRole('button', { name: 'No thanks' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-reopen')));
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  expect(await page.locator('html').getAttribute('data-fullscreen-shown')).toBe('1');
  expect(await page.locator('html').getAttribute('data-fullscreen-requests')).toBe('0');
});

test('fullscreen offer accept requests synchronously and stays dismissed after refusal', async ({ page }) => {
  await open(page, 'fullscreen-offer', 'shown', 'en', false);
  await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-refuse')));
  await page.getByRole('button', { name: 'Go fullscreen' }).click();
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  expect(await page.locator('html').getAttribute('data-fullscreen-requests')).toBe('1');
  expect(await page.locator('html').getAttribute('data-fullscreen-request-gesture')).toBe('true');
  await expect(page.locator('#toast')).toContainText('Could not change fullscreen. Try again in Settings.');
  await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-reopen')));
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
});

test('fullscreen settings restores browser state and explains a denied request', async ({ page }) => {
  await open(page, 'settings-fullscreen', 'supported', 'en', false);
  await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-refuse')));
  await page.locator('#c-fullscreen [role=switch]').click();
  await expect(page.locator('#c-fullscreen [role=switch]')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#fullscreen-status')).toHaveText('Could not change fullscreen. Try again in Settings.');
});

test('unsupported fullscreen shows a home-screen hint in settings and a one-time popup', async ({ page }) => {
  await open(page, 'settings-fullscreen', 'unsupported', 'en', false);
  await expect(page.locator('#fullscreen-home-hint')).toHaveText('Add this page to your home screen to play without the browser bars.');
  await expect(page.locator('#c-fullscreen [role=switch]')).not.toBeVisible();
  await open(page, 'fullscreen-offer', 'unsupported', 'en', false);
  await expect(page.locator('#fullscreen-offer')).toBeVisible();
  await expect(page.locator('#fullscreen-offer-body')).toHaveText('Add this page to your home screen to play without the browser bars.');
  await expect(page.locator('#fullscreen-accept')).not.toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-reopen')));
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  expect(await page.locator('html').getAttribute('data-fullscreen-shown')).toBe('1');
  expect(await page.locator('html').getAttribute('data-fullscreen-requests')).toBe('0');
});

for (const id of ['settings-fullscreen', 'fullscreen-offer']) for (const state of ['standalone-supported', 'standalone-unsupported']) {
  test(`fullscreen ${id} ${state} suppresses home-screen hints`, async ({ page }) => {
    await open(page, id, state);
    if (id === 'settings-fullscreen') {
      await expect(page.locator('#fullscreen-home-hint')).not.toBeVisible();
      if (state === 'standalone-supported') await expect(page.locator('#c-fullscreen [role=switch]')).toBeVisible();
      else await expect(page.locator('#r-fullscreen')).not.toBeVisible();
    } else {
      await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
      expect(await page.locator('html').getAttribute('data-fullscreen-shown')).toBe('0');
      expect(await page.locator('html').getAttribute('data-fullscreen-requests')).toBe('0');
    }
  });
}

for (const state of ['deferred-supported', 'deferred-unsupported']) {
  test(`fullscreen ${state} waits unconsumed for the main menu`, async ({ page }) => {
    await open(page, 'fullscreen-offer', state);
    await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-fullscreen-shown', '0');
    await page.evaluate(() => document.dispatchEvent(new Event('fixture-fullscreen-home')));
    await expect(page.locator('#fullscreen-offer')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-fullscreen-shown', '1');
    await expect(page.locator('#fullscreen-accept')).toHaveJSProperty('hidden', state === 'deferred-unsupported');
  });
}
