import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// #1825: the native dialog module's mechanics on a bare board. The fullscreen, referral and navigation-leave specs cover
// what each offer adds: its content and its answer.
async function open(page: Page): Promise<void> {
  await openVerifiedFrame(page, 'native-dialog', 'open');
  await expect(page.locator('#native-dialog-no')).toBeFocused();
}

const answer = (page: Page) => page.locator('html').getAttribute('data-dialog-answer');

async function expectDismissedToOpener(page: Page, how: string): Promise<void> {
  await expect(page.locator('#native-dialog'), how).not.toBeVisible();
  expect(await answer(page), how).toBe('dismissed');
  await expect(page.locator('#native-dialog-opener'), how).toBeFocused();
}

test('a tap on the dim and Escape each dismiss and give the focus back to the opener', async ({ page }) => {
  await open(page);
  await page.mouse.click(8, 8);
  await expectDismissedToOpener(page, 'dim tap');
  await page.keyboard.press('Enter');
  await expect(page.locator('#native-dialog-no')).toBeFocused();
  await page.keyboard.press('Escape');
  await expectDismissedToOpener(page, 'Escape');
});

test('a drag that starts on the board and ends on the dim keeps it open', async ({ page }) => {
  await open(page);
  const box = (await page.locator('#native-dialog .board').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(8, 8);
  await page.mouse.up();
  await expect(page.locator('#native-dialog')).toBeVisible();
  expect(await answer(page)).toBe('pending');
});

test('a press on the dim released inside the board keeps it open', async ({ page }) => {
  await open(page);
  const box = (await page.locator('#native-dialog .board').boundingBox())!;
  await page.mouse.move(8, 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.up();
  await expect(page.locator('#native-dialog')).toBeVisible();
  expect(await answer(page)).toBe('pending');
});

test('keys pressed inside never reach the page, and focus moved outside comes back inside', async ({ page }) => {
  await open(page);
  const outside = () => page.locator('html').getAttribute('data-keys-outside');
  const before = await outside();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('a');
  expect(await outside()).toBe(before);
  // The page behind a modal dialog is inert: it cannot take the focus.
  await page.locator('#native-dialog-opener').focus();
  await expect(page.locator('#native-dialog-opener')).not.toBeFocused();
});

for (const state of ['dismissed', 'focus-return']) {
  test(`catalog state native-dialog · ${state} verifies`, async ({ page }) => { await openVerifiedFrame(page, 'native-dialog', state); });
}
