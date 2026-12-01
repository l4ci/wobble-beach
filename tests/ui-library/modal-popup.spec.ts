import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// #1763: the popup module's interface on a bare screen. The rules and weekly event specs cover what each screen adds.
async function open(page: Page): Promise<void> {
  await openVerifiedFrame(page, 'modal-popup', 'open');
  await expect(page.locator('#popup-close')).toBeFocused();
}

async function expectClosedToOpener(page: Page, how: string): Promise<void> {
  await expect(page.locator('#popup'), how).toBeHidden();
  await expect(page.locator('#popup-opener'), how).toBeFocused();
  await expect(page.locator('#popup-opener'), how).toHaveAttribute('aria-expanded', 'false');
  expect(await page.locator('#popup').evaluate(el => el.matches(':modal')), how).toBe(false);
}

test('close button, backdrop tap, Escape and Back each close the popup and give the focus back', async ({ page }) => {
  await open(page);
  const closers: [string, () => Promise<unknown>][] = [
    ['close button', () => page.locator('#popup-close').click()],
    ['backdrop tap', () => page.locator('#popup').click({ position: { x: 4, y: 4 } })],
    ['Escape', () => page.keyboard.press('Escape')],
    ['Back', () => page.evaluate(() => window.__modalPopupFixture!.back())],
  ];
  for (const [how, closeIt] of closers) {
    if (await page.locator('#popup').isHidden()) await page.locator('#popup-opener').click();
    expect(await page.locator('#popup').evaluate(el => el.matches(':modal')), how).toBe(true);
    await closeIt();
    await expectClosedToOpener(page, how);
  }
});

test('Tab wraps at both ends and arrows move the focus without leaving the popup', async ({ page }) => {
  await open(page);
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('#popup'));
  // The ends of the ring, in DOM order: First, Second, Close.
  await page.keyboard.press('Tab');
  await expect(page.locator('#popup-first'), 'Tab on the last control wraps to the first').toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#popup-close'), 'Shift+Tab on the first control wraps to the last').toBeFocused();
  await page.locator('#popup-first').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#popup-second')).toBeFocused();
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown']) {
    await page.keyboard.press(key);
    expect(await inside(), key).toBe(true);
  }
});

for (const state of ['closed', 'focus-return']) {
  test(`catalog state modal-popup · ${state} verifies`, async ({ page }) => { await openVerifiedFrame(page, 'modal-popup', state); });
}

declare global { interface Window { __modalPopupFixture?: { back(): void } } }
