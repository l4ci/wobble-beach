import { expect, test, type Page } from '../support/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { expectBooted, waitForRealFrames } from './wait-for-state';
import { finishAnimations } from './scenarios';

const MENUS: { name: string; button: string; row?: string; id: string; path: string; back: string }[] = [
  { name: 'Play', button: '#m-playbig', id: 'm-sub', path: '/play', back: '#m-sub-back' },
  { name: 'Goals', button: '#m-quests', id: 'm-quests-screen', path: '/quests', back: '#quest-close' },
  { name: 'Profile', button: '#m-profile1', row: '#pm-me', id: 'm-me', path: '/me', back: '#me-back' },   // through the first row of the profile menu
  { name: 'Watch', button: '#m-replays1', id: 'm-replays', path: '/watch', back: '#m-replays-back' },
  { name: 'News', button: '#m-news-icon', id: 'm-news', path: '', back: '#m-news-back' },
  { name: 'Settings', button: '#settings-button', id: 'm-settings', path: '/settings', back: '#m-settings-back' },
];
const camera = (page: Page) => page.evaluate(() => structuredClone(window.__wbDebug!.session().camera));
async function settle(page: Page) {
  await finishAnimations(page);
  await page.evaluate(() => document.fonts.ready);
  await waitForRealFrames(page, 2);
  await page.evaluate(() => window.__tick(30));
}
async function boot(page: Page, lazy = false) {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' }, () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons };
    Object.assign(window, { cameraPad: pad });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await page.goto(`/dist/index.html?wbdebug=1${lazy ? '&wblazy=1' : ''}`);
  await expectBooted(page);
  await settle(page);
}
async function padTap(page: Page, button: number) {
  await page.evaluate(button => {
    const pad = (window as unknown as { cameraPad: { buttons: { pressed: boolean; value: number }[] } }).cameraPad;
    pad.buttons[button] = { pressed: true, value: 1 }; window.__tick(2);
    pad.buttons[button] = { pressed: false, value: 0 }; window.__tick(2);
  }, button);
}
for (const lazy of [false, true]) for (const menu of MENUS) test(`${menu.name} ${lazy ? 'lazy ' : ''}keeps the home camera through keyboard/pad entry, reload and sibling navigation @desktop @mobile`, async ({ page }, info) => {
  // A phone taps: a mouse left where Back was opens the gear's label over the News icon (WebKit).
  const press = (selector: string) => info.project.use.hasTouch ? page.tap(selector) : page.click(selector);
  await boot(page, lazy);
  const home = (await camera(page)).cur;
  // The PLAY panel covers the lower part of the home (#3084): the scene moves up, with the same centre. Above the panel of a short phone
  // there is a little less room than on the home, so the figure may be up to 5% smaller there, never larger (#3253).
  const over = menu.id === 'm-sub', open = over ? { ...home, ay: expect.any(Number), zoom: expect.any(Number) } : home;
  await page.locator(menu.button).focus();
  await page.keyboard.press('Enter');
  if (menu.row) { await expect(page.locator(menu.row)).toBeFocused(); await page.keyboard.press('Enter'); }
  await expect(page.locator(`#${menu.id}`)).toHaveJSProperty('hidden', false);
  expect((await camera(page)).to, 'opening target').toEqual(open);
  await settle(page);
  expect((await camera(page)).cur, 'open').toEqual(open);
  if (over) {
    const { ay, zoom } = (await camera(page)).cur;
    expect(ay, 'the scene stands above the panel').toBeLessThan(home.ay);
    expect(zoom, 'the figure does not grow').toBeLessThanOrEqual(home.zoom);
    expect(zoom, 'the figure keeps its size').toBeGreaterThanOrEqual(0.95 * home.zoom);
  }
  const path = menu.path || new URL(page.url()).hash.slice(1);
  await press(menu.back);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  if (!over) expect((await camera(page)).cur, 'closing keeps the camera before another tick').toEqual(home);
  await settle(page);
  expect((await camera(page)).cur, 'in-app Back').toEqual(home);
  await page.locator(menu.button).focus(); await padTap(page, 0);
  if (menu.row) { await expect(page.locator(menu.row)).toBeFocused(); await padTap(page, 0); }
  await expect(page.locator(`#${menu.id}`)).toHaveJSProperty('hidden', false);
  expect((await camera(page)).to, 'pad entry').toEqual(open);
  await padTap(page, 1);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  if (!over) expect((await camera(page)).cur, 'pad Back keeps the camera during the close').toEqual(home);
  await settle(page);
  expect((await camera(page)).cur, 'pad Back').toEqual(home);
  await press(menu.button);
  if (menu.row) await press(menu.row);
  await expect(page.locator(`#${menu.id}`)).toHaveJSProperty('hidden', false);
  await page.reload();
  await expectBooted(page, `#${menu.id}`); await settle(page);
  await expect(page.locator(`#${menu.id}`)).toHaveJSProperty('hidden', false);
  expect((await camera(page)).cur, 'address after reload').toEqual(open);
  // Start at a court screen, then enter by address: there is no home zoom to inherit.
  await page.evaluate(() => { location.hash = '/play/online'; });
  await expect(page.locator('#m-online')).toHaveJSProperty('hidden', false);
  await page.evaluate(path => { location.hash = path; }, path);
  await expect(page.locator(`#${menu.id}`)).toHaveJSProperty('hidden', false);
  await settle(page);
  expect((await camera(page)).cur, 'entry from court').toEqual(open);
  await page.evaluate(() => { location.hash = '/profile/achievements'; });
  await expect(page.locator('#m-quests-screen')).toHaveJSProperty('hidden', false);
  await settle(page);
  expect((await camera(page)).cur, 'sibling screen').toEqual(home);
  await page.evaluate(() => { location.hash = ''; });
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await settle(page);
  expect((await camera(page)).cur, 'return home').toEqual(home);
});

test('Credits inherits home or court; pause Settings keeps the match background @desktop @mobile', async ({ page }) => {
  await boot(page);
  const home = (await camera(page)).cur;
  await page.click('#settings-button'); await page.click('#settings-credits');
  await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
  await settle(page);
  expect((await camera(page)).cur).toEqual(home);
  await page.evaluate(() => { location.hash = '/play/online'; });
  await expect(page.locator('#m-online')).toHaveJSProperty('hidden', false);
  const court = (await camera(page)).cur;
  await page.evaluate(() => { location.hash = '/credits'; });
  await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
  await settle(page);
  expect((await camera(page)).cur).toEqual(court);
  await page.evaluate(() => { location.hash = '/play/bot'; });
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await page.click('#m-play'); await page.evaluate(() => window.__tick(200));
  await page.click('#menubtn');
  // The pause opens at the height of every panel (#3078), so the notice of the Credits achievement can lie over its first button: a click sends it away.
  const notice = page.locator('#toast > .achtoast');
  if (await notice.count()) { await notice.click(); await expect(notice).toHaveCount(0); }
  await page.click('#p-settings');
  const paused = (await camera(page)).cur;
  expect(paused).toEqual(court);
  const world = () => page.evaluate(() => window.__wbDebug!.online.world());
  const before = await world();
  await settle(page);
  expect((await camera(page)).cur).toEqual(paused);
  expect(await world()).toEqual(before);
  await expect(page.locator('#settings-credits')).toBeHidden();
});
