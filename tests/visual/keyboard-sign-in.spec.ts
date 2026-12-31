import { expect, test, type Page } from '../support/test';
import { stubApi } from '../support/cloud-api';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

// #3234: the keyboard of a phone makes the visible part of the window small. A controlled VisualViewport plays its part here.
const SIZES = [
  { name: 'upright', width: 393, height: 852, visible: 400 },
  { name: 'small fold', width: 420, height: 590, visible: 250 },
  { name: 'sideways', width: 852, height: 393, visible: 170 },
] as const;

async function boot(page: Page, width: number, height: number, profile = false) {
  await page.setViewportSize({ width, height });
  await stubApi(page, { answer: (route, path, request) =>
    request.method() === 'POST' && path.startsWith('/api/account/login') ? route.fulfill({ status: 202, json: { status: 'sent' } }) : undefined });
  await page.addInitScript(({ width, height }) => {
    const viewport = Object.assign(new EventTarget(), { width, height, offsetLeft: 0, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
  }, { width, height });
  if (profile) await seedPage(page, { preset: PRESETS.player });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
}

async function keyboard(page: Page, height: number) {
  await page.evaluate(height => { Object.assign(window.visualViewport!, { height }); window.visualViewport!.dispatchEvent(new Event('resize')); }, height);
  await expect.poll(() => page.evaluate(() => document.body.getBoundingClientRect().height)).toBe(height);
  await finishAnimations(page);
}

/** The whole element lies in the visible part of the scrolling card, and nothing covers its middle. */
async function expectClear(page: Page, selector: string, visible: number) {
  await expect.poll(() => page.locator(selector).evaluate((el, visible) => {
    const box = el.getBoundingClientRect(), card = el.closest('.cv')!.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { inCard: box.top >= card.top - 1 && box.bottom <= Math.min(card.bottom, visible) + 1, free: hit === el || el.contains(hit) };
  }, visible), { message: `${selector} is in view and free` }).toEqual({ inCard: true, free: true });
}

/** How the bar at the bottom of the open card is placed. */
const barPosition = (page: Page) => page.locator('#ob-loginview > .actions').evaluate(el => getComputedStyle(el).position);

for (const size of SIZES) test(`sign-in fields stay in view above the keyboard: ${size.name} @desktop`, async ({ page }) => {
  await boot(page, size.width, size.height);
  await page.locator('#ob-login').click();
  expect(await barPosition(page)).toBe('sticky');
  await page.locator('#ob-email').click();
  await keyboard(page, size.visible);
  expect(await barPosition(page)).toBe('static');
  await expectClear(page, '#ob-email', size.visible);
  await expectClear(page, '#ob-login-send', size.visible);
  await page.locator('#ob-email').fill('player@example.com');
  await page.locator('#ob-login-send').click();
  await expect(page.locator('#ob-resend')).toBeVisible();
  await page.locator('#ob-code').click();
  await expectClear(page, '#ob-code', size.visible);
  await expectClear(page, '#ob-code-send', size.visible);
  // The keyboard closes: the bar and the language list are back.
  await page.locator('#ob-code').blur();
  await keyboard(page, size.height);
  expect(await barPosition(page)).toBe('sticky');
  await expect(page.locator('#ob-lang')).toBeVisible();
});

for (const size of SIZES) test(`the Account window keeps its field in view above the keyboard: ${size.name} @desktop`, async ({ page }) => {
  await boot(page, size.width, size.height, true);
  await page.goto('/dist-cloud/index.html#/account');
  const field = page.locator('#account-email');
  await field.click();
  await keyboard(page, size.visible);
  await expectClear(page, '#account-email', size.visible);
});
