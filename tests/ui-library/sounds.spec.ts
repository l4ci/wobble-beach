import { expect, test } from '@playwright/test';
import { SOUNDS } from '../../tools/ui-library/sound-catalog';

const route = '/tools/ui-library/sounds.html';

test('the sound library lists each sound with a code and description, and plays them without error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(route);
  const rows = page.locator('#groups li[data-code]');
  expect(await rows.count()).toBe(SOUNDS.length);
  for (const code of ['hit.smash.s1', 'wall', 'net', 'countdown', 'serve', 'point.bell', 'end.bubup', 'ui.tap', 'ui.open', 'ui.close', 'ui.purchase', 'ui.error', 'reward.gold', 'reward.quest', 'reward.levelup', 'reward.item', 'reward.tournament', 'scenery.whale']) await expect(page.locator(`li[data-code="${code}"]`)).toHaveCount(1);
  for (const li of await rows.all()) await expect(li.locator('.when')).not.toBeEmpty();
  for (const li of await rows.all()) await li.getByRole('button').click();
  await expect(page.locator('#last-played')).toHaveText('Played scenery.cloud');
  expect(errors).toEqual([]);
});

test('rally sequences play in order and follow the chosen style', async ({ page }) => {
  await page.goto(route);
  await page.locator('#point-style').selectOption('bell');
  await page.locator('li[data-code="seq.set-end"] button').click();
  await expect(page.locator('#last-played')).toHaveText('Played end.bell', { timeout: 5000 });
  await expect(page.locator('#sequences li')).toHaveCount(7);
});

test('the volume control uses the game curve', async ({ page }) => {
  await page.goto(route);
  await expect(page.locator('#volume-readout')).toContainText('10 / 10, gain 1.00');
  await page.locator('#volume').fill('5');
  await expect(page.locator('#volume-readout')).toContainText('5 / 10, gain 0.25');
});

test('the menu music decodes in the browser, finds its loop points and stops (#2315)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(route);
  await page.locator('#music-play').click();
  // The shipped track lasts 3:13; the loop ends where its decay reaches silence and starts after the crossfade.
  await expect(page.locator('#music-status')).toHaveText(/^Playing beach, loop 1\.\d\d s to 19\d\.\d\d s$/, { timeout: 20_000 });
  await page.locator('#music-loop').click();
  await expect(page.locator('#music-status')).toHaveText(/^Playing beach/);
  await page.locator('#music-stop').click();
  await expect(page.locator('#music-status')).toHaveText('Stopped');
  expect(errors).toEqual([]);
});
