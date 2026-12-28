import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { SEQUENCES, SOUNDS } from '../../tools/ui-library/sound-catalog';
import { collectPageErrors } from '../support/page-errors';

const route = '/tools/ui-library/sounds.html';

test('the sound library lists each sound with a code and description, and plays them without error', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto(route);
  const rows = page.locator('#groups li[data-code]');
  expect(await rows.count()).toBe(SOUNDS.length);
  for (const code of ['hit.smash.s1', 'wall', 'net', 'countdown', 'serve', 'point.bell', 'end.bubup', 'ui.tap', 'ui.open', 'ui.close', 'ui.purchase', 'ui.error', 'reward.gold', 'reward.quest', 'reward.levelup', 'reward.item', 'reward.tournament', 'scenery.whale', 'background.beach', 'background.moon']) await expect(page.locator(`li[data-code="${code}"]`)).toHaveCount(1);
  for (const li of await rows.all()) await expect(li.locator('.when')).not.toBeEmpty();
  for (const li of await rows.all()) await li.getByRole('button').click();
  await expect(page.locator('#last-played')).toHaveText(`Played ${SOUNDS.at(-1)!.code}`);
  expect(errors).toEqual([]);
});

test('rally sequences play in order and follow the chosen style', async ({ page }) => {
  await page.goto(route);
  await page.locator('#point-style').selectOption('bell');
  await page.locator('li[data-code="seq.set-end"] button').click();
  await expect(page.locator('#last-played')).toHaveText('Played end.bell', { timeout: 5000 });
  await expect(page.locator('#sequences li')).toHaveCount(SEQUENCES.length);
});

test('the volume control uses the game curve', async ({ page }) => {
  await page.goto(route);
  await expect(page.locator('#volume-readout')).toContainText('10 / 10, gain 1.00');
  await page.locator('#volume').fill('5');
  await expect(page.locator('#volume-readout')).toContainText('5 / 10, gain 0.25');
});

test('the menu music decodes in the browser, finds its loop points and stops (#2315)', async ({ page }) => {
  const errors = collectPageErrors(page);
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

test('catalog Sounds opens the shared player, filters by code and plays a menu sound on a phone', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await openCase(page, 'home-profile', { query: 'locale=en' });
  await page.locator('#browser > summary').click();
  await page.getByRole('link', { name: 'Sounds' }).click();
  await expect(page).toHaveURL(/case=sounds&locale=en/);
  await expect(page.locator('#check-summary')).toHaveAttribute('data-result', 'pass', { timeout: 15000 });
  const frame = page.frameLocator('#preview iframe');
  await expect(frame.locator('#groups li')).toHaveCount(SOUNDS.length);
  await expect(frame.locator('#sequences li')).toHaveCount(SEQUENCES.length);
  expect(await frame.locator('#sound-library').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await frame.getByLabel('Search sounds').fill('UI.OPEN');
  await expect(frame.locator('li:visible code')).toHaveText(['seq.shop-visit', 'ui.open']);
  await frame.getByLabel('Sound group').selectOption('reward');
  await expect(frame.locator('#sound-count')).toHaveText('No matches');
  await frame.getByLabel('Search sounds').fill('');
  await frame.locator('[data-code="reward.gold"] button').click();
  await expect(frame.locator('#last-played')).toHaveText('Played reward.gold');
  await page.locator('#reset').click();
  await expect(frame.locator('#sound-group')).toHaveValue('');
  await expect(frame.locator('#last-played')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('catalog music loads on demand in the isolated frame and stops when leaving Sounds', async ({ page }) => {
  const errors = collectPageErrors(page);
  const files: string[] = [];
  page.on('request', request => { if (request.url().includes('/music/beach.mp3')) files.push(request.url()); });
  const frame = await openCase(page, 'sounds');
  expect(files).toEqual([]);
  await frame.locator('#music-play').click();
  await expect(frame.locator('#music-status')).toHaveText(/^Playing beach, loop /, { timeout: 20000 });
  await frame.locator('#music-loop').click();
  await expect(frame.locator('#music-status')).toHaveText(/^Playing beach/);
  await frame.locator('#music-stop').click();
  await expect(frame.locator('#music-status')).toHaveText('Stopped');
  await frame.locator('#music-play').click();
  const player = page.frames().find(f => f.url().includes('case=sounds') && f !== page.mainFrame())!;
  await page.locator('[data-case-id="registry-balls"]').click();
  expect(player.isDetached()).toBe(true);
  await expect(page.locator('#case-id')).toHaveText('registry-balls');
  expect(errors).toEqual([]);
});
