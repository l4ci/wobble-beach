import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/**
 * #2524: with no friends, the Friends tab shows "Invite friends" (the profile's component) under its empty line. It fits a phone
 * and a desktop card, and keyboard and pad focus reach Copy link.
 */
const LAYOUTS = [{ name: 'phone', width: 360, height: 740 }, { name: 'desktop', width: 1280, height: 800 }] as const;

for (const layout of LAYOUTS) {
  test(`2524 empty Friends tab: the invite fits the card (${layout.name})`, async ({ page }) => {
    await page.setViewportSize({ width: layout.width, height: layout.height });
    await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
    const fits = await page.locator('#fr-invite').evaluate(pane => {
      const card = document.getElementById('m-friends')!.getBoundingClientRect();
      return [...pane.querySelectorAll<HTMLElement>('#fr-ref-intro, #fr-ref-link-value, #fr-ref-copy, #fr-ref-share')].map(el => {
        const box = el.getBoundingClientRect();
        return { id: el.id, inside: box.width > 0 && box.left >= card.left && box.right <= card.right, clipped: el.scrollWidth > el.clientWidth };
      });
    });
    expect(fits.map(f => f.id)).toEqual(['fr-ref-intro', 'fr-ref-link-value', 'fr-ref-copy', 'fr-ref-share']);
    for (const f of fits) expect(f, `${f.id} inside the card, not clipped`).toEqual({ id: f.id, inside: true, clipped: false });
  });
}

test('2524 empty Friends tab: Tab from the Friends tab reaches Copy link, then Share', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
  await page.locator('#fr-tab-friends').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#fr-ref-copy')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#fr-ref-share')).toBeFocused();
});

test('2524 empty Friends tab: pad down from the Friends tab reaches Copy link', async ({ page }) => {
  // The catalog state presses pad down through the game's navigation and checks the focus (`focused: true`).
  await openVerifiedFrame(page, 'friends', 'invite-pad-focus');
  await expect(page.locator('#fr-ref-copy')).toBeFocused();
});
