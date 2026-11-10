import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './errors';

// Accessibility markup of the production build (#831, #833, #836, #837, #839, #841). No pixels are compared.
const BUILD = '/dist/index.html';

async function onboard(page: Page): Promise<void> {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
}

test('menu screens: zoom allowed, main landmark, h1 title, dialog card, hidden page behind (#831 #839 #841) @desktop', async ({ page }) => {
  const errors = collectErrors(page);
  await onboard(page);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', 'width=device-width, initial-scale=1');
  await expect(page.locator('main#menu')).toHaveCount(1);
  await expect(page.locator('h1#m-title')).toBeVisible();
  const card = page.locator('#m-onboard');
  await expect(card).toHaveAttribute('role', 'dialog');
  await expect(card).toHaveAccessibleName('Wobble Beach');
  for (const id of ['wrap', 'help', 'version']) await expect(page.locator('#' + id)).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#toast')).toHaveAttribute('role', 'status');
  await expect(page.locator('#toast')).toHaveAttribute('aria-live', 'polite');
  // Name inputs and dice buttons are named (#836).
  await expect(page.locator('#ob-name')).toHaveAccessibleName('Name');
  await expect(page.locator('#ob-rnd')).toHaveAccessibleName('Random name');
  expect(errors).toEqual([]);
});

test('home screen leaves the page readable and an unlocked tile has no lock reason (#833) @desktop', async ({ page }) => {
  await onboard(page);
  await page.fill('#ob-name', 'Aria');
  await page.click('#ob-go');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  for (const id of ['wrap', 'version']) await expect(page.locator('#' + id)).not.toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#m-inv1')).not.toHaveAttribute('aria-describedby', /.+/);
});

test('the match canvas is an image with a name and zoom is locked while it is the surface (#831 #837) @desktop', async ({ page }) => {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('canvas#c')).toHaveAttribute('role', 'img');
  await expect(page.locator('canvas#c')).toHaveAttribute('aria-label', 'Beach volleyball match');
  await page.evaluate(() => document.getElementById('menu')!.classList.add('hidden'));
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /user-scalable=no/);
  await page.evaluate(() => document.getElementById('menu')!.classList.remove('hidden'));
  await expect(page.locator('meta[name=viewport]')).not.toHaveAttribute('content', /user-scalable/);
});
