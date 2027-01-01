import { expect, test } from '../support/test';
import { openVerifiedFrame } from './verified-frame';

// #3257: focus and questions on the shorter way to a match, which a keyboard or a pad walks.
const count = '#t-players > .ptile:not(.add)';

test('"Add player" keeps the focus, so each next press adds one', async ({ page }) => {
  await openVerifiedFrame(page, 'tournament-setup', 'default', 'noon', { locale: 'en' });
  await page.locator('#t-add').focus();
  for (let n = 5; n <= 8; n++) {
    await page.keyboard.press('Enter');
    await expect(page.locator(count)).toHaveCount(n);
    await expect(page.locator('#t-add')).toBeFocused();
  }
});

test('Escape closes the player card and Remove leaves the focus on the next tile', async ({ page }) => {
  await openVerifiedFrame(page, 'tournament-setup', 'default', 'noon', { locale: 'en' });
  await page.locator('#t-tile-1').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#t-player-pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#t-player-pop')).toBeHidden();
  await expect(page.locator('#t-tile-1')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('#t-player-foot .rm').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(count)).toHaveCount(3);
  await expect(page.locator('#t-player-pop')).toBeHidden();
  await expect(page.locator('#t-tile-1')).toBeFocused();
});

test('the closed rules line of the tournament names the format as it is chosen', async ({ page }) => {
  await openVerifiedFrame(page, 'tournament-setup', 'rules-folded', 'noon', { locale: 'en' });
  await expect(page.locator('#t-fold-sub')).toHaveText('Best of 3 · Normal · to 15 · Single Elimination');
  await page.locator('#t-fold-head').click();
  await page.locator('#t-format .strip-opt').nth(1).click();
  await page.locator('#t-fold-head').click();
  await expect(page.locator('#t-fold-sub')).toHaveText('Best of 3 · Normal · to 15 · Double Elimination');
});

test('the door of a room asks with the focus on Back, and Back returns it to the door', async ({ page }) => {
  await openVerifiedFrame(page, 'cup-room-host', 'room', 'noon', { locale: 'en' });
  await page.locator('#cup-foot [data-act="ask"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cup-foot [data-act="stay"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cup-foot [data-act="ask"]')).toBeFocused();
});

for (const state of ['leave-asked-started', 'leave-answered-late']) test(`no answer to "leave" gives up a started tournament: ${state}`, async ({ page }) => {
  await openVerifiedFrame(page, 'cup-room-host', state, 'noon', { locale: 'en' });
  await expect(page.locator('#cup-foot [data-act="ask"]')).toHaveText('Give up');
  await expect(page.locator('#cup-foot .danger-fill')).toHaveCount(0);
  await expect(page.locator('body[data-cup-left]')).toHaveCount(0);
});
