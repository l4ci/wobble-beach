import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// #2164: the portrait match hint, rendered by the canonical component in the catalog.
for (const state of ['shown', 'hidden', 'closed']) {
  test(`rotate-hint ${state} passes its state verification`, async ({ page }) => {
    await openVerifiedFrame(page, 'rotate-hint', state);
  });
}

test('rotate-hint fits a 320 px portrait phone in German and its X closes it', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openVerifiedFrame(page, 'rotate-hint', 'shown', 'noon', { locale: 'de' });
  const hint = page.locator('#rotate-hint');
  await expect(hint).toBeVisible();
  // The text fits its line box; the banner and its corner X (which overhangs the corner like a card's X) stay on screen.
  expect(await hint.evaluate(element => {
    const inside = (box: DOMRect) => box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
    const text = element.querySelector('p')!;
    return inside(element.getBoundingClientRect()) && inside(element.querySelector('#rotate-hint-close')!.getBoundingClientRect()) && text.scrollWidth <= text.clientWidth + 1;
  })).toBe(true);
  // Only the X takes taps; the banner lets play through.
  await expect(hint).toHaveCSS('pointer-events', 'none');
  await page.locator('#rotate-hint-close').click();
  await expect(hint).toBeHidden();
});
