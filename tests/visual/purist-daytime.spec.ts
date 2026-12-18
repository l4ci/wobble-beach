import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { collectErrors } from './errors';
import { waitForBuildBoot } from './wait-for-state';
import { pickLang } from './settings-lang';

test.use({ locale: 'de-DE' });

// Sample the canvas itself: menus are DOM overlays, and this sky point has no clouds, HUD or sun.
const sky = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector('canvas')!;
  return Array.from(canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data);
});
const tick = (page: Page) => page.evaluate(() => window.__tick(1));

test('Purist toggles pinned night to menu noon during a paused match @desktop @mobile', async ({ page }) => {
  const errors = collectErrors(page);
  const preset = { ...PRESETS.twoPlayersScenery };
  preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']!), mode: 'bot', devs: ['auto', 'arrows'] });
  await seedPage(page, { preset, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, test.info().timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  // The Lobby home zooms the camera on the wobble, so (5,5) is a different crop of the sky gradient there than in a match.
  // Noon needs a baseline for the same camera as the match: the menu's Play screen shows the unzoomed menu noon (Settings keeps the home zoom, #1244).
  await page.evaluate(() => window.__tick(60));   // the home camera tween has settled
  const homeNoon = await sky(page);
  expect(homeNoon[3], 'the home baseline must be a painted frame').toBe(255);
  await page.click('#m-playbig');
  await page.evaluate(() => window.__tick(60));
  const menuNoon = await sky(page);
  expect(menuNoon[3], 'the noon baseline must be a painted frame').toBe(255);
  await page.click('#m-sub-back');
  await page.evaluate(() => window.__wbDebug!.pinDaytime('night'));
  await page.click('#m-playbig');
  await page.click('.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(220));
  const regularNight = await sky(page);
  expect(regularNight).not.toEqual(menuNoon);
  await page.keyboard.press('Escape');
  await page.click('#p-settings');
  const before = await page.evaluate(() => window.__wbDebug!.online.world());
  await page.locator('#c-purist .swt').click();
  expect(await page.evaluate(() => window.__wbDebug!.online.world())).toEqual(before);
  await tick(page);
  expect(await sky(page)).toEqual(menuNoon);
  await page.click('#h-purist .helpbtn');
  await expect(page.locator('#h-purist .helppanel')).toContainText('Mittagslicht');
  await pickLang(page, 'English');
  await expect(page.locator('#h-purist .helppanel')).toContainText('noon');
  await page.click('#m-settings-back');
  await page.click('#p-resume');
  await tick(page);
  expect(await sky(page)).toEqual(menuNoon);
  await page.keyboard.press('Escape');
  await page.click('#p-main');
  await page.evaluate(() => window.__tick(2));
  await page.click('#go-exit');
  await page.evaluate(() => window.__tick(60));
  expect(await sky(page), 'the home keeps its zoomed noon while Purist is active').toEqual(homeNoon);
  await page.click('#m-playbig');
  await page.click('.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await tick(page);
  expect(await sky(page), 'a new match stays at noon while Purist is active').toEqual(menuNoon);
  await page.keyboard.press('Escape');
  await page.click('#p-settings');
  await page.locator('#c-purist .swt').click();
  await tick(page);
  expect(await sky(page), 'disabling must reveal the still-pinned night').toEqual(regularNight);
  await page.click('#m-settings-back');
  await page.click('#p-main');
  await page.evaluate(() => window.__tick(2));
  await page.click('#go-exit');
  await page.click('#m-playbig');
  await page.click('.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await tick(page);
  expect(await sky(page), 'starting again must retain the night pin').toEqual(regularNight);
  expect(errors).toEqual([]);
});
