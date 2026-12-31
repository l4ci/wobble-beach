import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { waitForBuildBoot } from './wait-for-state';
import { pickLang } from './settings-lang';

test.use({ locale: 'de-DE' });

// Sample the canvas itself: menus are DOM overlays, and this sky point has no clouds, HUD or sun. Tall screens fade the sky out
// into the page above the art, so the sample sits 30 rows below the first fully opaque row of its column.
const sky = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector('canvas')!, c = canvas.getContext('2d')!;
  const column = c.getImageData(5, 0, 1, canvas.height).data;
  let row = 0;
  while (row < canvas.height - 31 && column[row * 4 + 3] !== 255) row++;
  return Array.from(c.getImageData(5, row + 30, 1, 1).data);
});
const tick = (page: Page) => page.evaluate(() => window.__tick(1));

test('Purist toggles pinned night to arena noon during a paused match @desktop @mobile', async ({ page }) => {
  const errors = collectErrors(page);
  const preset = { ...PRESETS.twoPlayersScenery };
  preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']!), mode: 'bot', devs: ['auto', 'arrows'] });
  await seedPage(page, { preset, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, test.info().timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  // The lobby and the illustrated court have different skies. Sample noon once in each.
  await page.evaluate(() => window.__tick(60));   // the home camera tween has settled
  const homeNoon = await sky(page);
  expect(homeNoon[3], 'the home baseline must be a painted frame').toBe(255);
  await page.evaluate(() => window.__wbDebug!.pinDaytime('noon'));
  await page.click('#m-playbig');
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(220));
  const arenaNoon = await sky(page);
  expect(arenaNoon[3], 'the arena baseline must be a painted frame').toBe(255);
  await page.evaluate(() => window.__wbDebug!.pinDaytime('night'));
  await tick(page);
  const regularNight = await sky(page);
  expect(regularNight).not.toEqual(arenaNoon);
  await page.keyboard.press('Escape');
  await page.click('#p-settings');
  const before = await page.evaluate(() => window.__wbDebug!.online.world());
  await page.locator('#c-purist .swt').click();
  expect(await page.evaluate(() => window.__wbDebug!.online.world())).toEqual(before);
  await tick(page);
  expect(await sky(page)).toEqual(arenaNoon);
  await page.click('#h-purist .helpbtn');
  await expect(page.locator('#h-purist .helppanel')).toContainText('Mittagslicht');
  await pickLang(page, 'English');
  await expect(page.locator('#h-purist .helppanel')).toContainText('noon');
  await page.click('#m-settings-back');
  await page.click('#p-resume');
  await tick(page);
  expect(await sky(page)).toEqual(arenaNoon);
  await page.keyboard.press('Escape');
  await page.click('#p-main');
  await page.evaluate(() => window.__tick(60));
  expect(await sky(page), 'the home keeps its zoomed noon while Purist is active').toEqual(homeNoon);
  await page.click('#m-playbig');
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await tick(page);
  expect(await sky(page), 'a new match stays at noon while Purist is active').toEqual(arenaNoon);
  await page.keyboard.press('Escape');
  await page.click('#p-settings');
  await page.locator('#c-purist .swt').click();
  await tick(page);
  expect(await sky(page), 'disabling must reveal the still-pinned night').toEqual(regularNight);
  await page.click('#m-settings-back');
  await page.click('#p-main');
  await page.click('#m-playbig');
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await tick(page);
  expect(await sky(page), 'starting again must retain the night pin').toEqual(regularNight);
  expect(errors).toEqual([]);
});
