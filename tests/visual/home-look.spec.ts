import { bootPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { openPauseSettings, openSetup } from './menu-entry';
import { seededProfiles, seedSave } from './seed-save';

// #3334: the wobble on the home screen is the player's, whoever the setup screen or the last match had on side 0.
const OWN = PRESETS.player;
const figure = (page: Page) => page.evaluate(() => window.__wbDebug!.botLooks()[0]!.skin);
const own = { id: 'bumps', parts: ['sunglasses'] };
/** Back from the setup lands on the mode list over the home scene, where the wobble already shows; Escape then closes the list. */
async function backFromSetup(page: Page): Promise<void> {
  await page.click('#m-back');
  expect(await figure(page)).toEqual(own);
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-playbig')).toBeVisible();
  expect(await figure(page)).toEqual(own);
}

for (const mode of ['bots', 'bot', '2p'] as const) {
  test(`home wobble stays the player's after ${mode} setup, match and back @desktop`, async ({ page }) => {
    await bootPage(page, { preset: OWN, clock: 'deterministic' });
    // Setup and back, without a match: the same frame as the home screen returns.
    await openSetup(page, mode);
    await backFromSetup(page);
    // A match, left through the pause menu, then setup and back once more.
    await openSetup(page, mode);
    await page.click('#m-play');
    await page.evaluate(() => window.__tick(30));
    const playing = await figure(page);
    if (mode === 'bots') {
      expect(playing).not.toEqual(own);   // in the match the bot keeps its look, also through the settings
      await openPauseSettings(page);
      await page.click('#m-settings-back');
      expect(await figure(page)).toEqual(playing);
    } else {
      expect(playing).toEqual(own);
      await page.keyboard.press('Escape');
    }
    await page.click('#p-main');
    const sure = page.locator('#p-give-up');
    if (await sure.isVisible()) await sure.click();
    await expect(page.locator('#m-playbig')).toBeVisible();
    expect(await figure(page)).toEqual(own);
    await openSetup(page, mode);
    await backFromSetup(page);
  });
}

test('home wobble stays the player\'s when another profile plays on the left @desktop', async ({ page }) => {
  // Two profiles, the active one on the right side of a local match.
  const [mine] = seededProfiles(OWN);
  const preset = { ...OWN, ...seedSave({ profiles: [mine!, { ...mine!, id: 'prof0002', name: 'Gast', skin: { id: 'plain', parts: ['cap:rot'] } }], activeId: mine!.id }) };
  const settings = Object.keys(preset).find(key => preset[key]!.includes('"coopProf"'))!;
  preset[settings] = preset[settings]!.replace('"coopProf":["__active",null]', '"coopProf":["prof0002","__active"]');
  await bootPage(page, { preset, clock: 'deterministic' });
  await openSetup(page, '2p');
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(30));
  expect((await figure(page)).parts).toEqual(['cap:rot']);   // the match is the other profile's on the left
  await page.keyboard.press('Escape');
  await page.click('#p-main');
  await expect(page.locator('#m-playbig')).toBeVisible();
  expect(await figure(page)).toEqual(own);
  await openSetup(page, '2p');
  await backFromSetup(page);
});
