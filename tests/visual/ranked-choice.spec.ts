import { clickTile, showTile } from '../support/play-panel';
import { expect, test, type Page } from '@playwright/test';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { openPlay, settleHome } from './menu-entry';
import { PRESETS, twoKontoDocs } from './presets';
import { sessionJson, stubApi } from '../support/cloud-api';
import { installMenuPad } from '../support/menu-pad';

/**
 * Ranked Classic and Turbo (#2926) in the real game: the way to the board, back from it, and what the search asks the server for.
 * The server is a stub: a leaderboard reply with or without `modes`, the ranked pass, and a signal socket that never finds an opponent.
 */
test.use({ locale: 'en-US' });
type Mode = 'classic' | 'turbo';
interface Server { /** What the leaderboard names: both modes, one (the switch is off), or no answer at all. */ board: 'both' | 'one' | 'down'; /** The mode in the pass reply; absent = the server does not repeat one. */ pass?: (asked?: Mode) => Mode | undefined }

async function boot(page: Page, server: Server): Promise<{ asked: (Mode | undefined)[]; sockets: () => number }> {
  page.setDefaultTimeout(8000);
  const saves = linkedSaves(twoKontoDocs), asked: (Mode | undefined)[] = [];
  let sockets = 0;
  await page.routeWebSocket(/.*/, () => { sockets++; });
  const me = { state: 'unrated' };
  await stubApi(page, { session: sessionJson({ accountId: 'acc1' }), answer: (route, path, request) => {
    if (path === '/api/leaderboard') return server.board === 'down' ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { top: [], me, asOf: 1, activeDays: 30, regional: [], ...(server.board === 'both' ? { mode: 'classic', modes: { classic: me, turbo: me } } : {}) } });
    if (path === '/api/account/matches/ranked') {
      const want = (request.postDataJSON() as { mode?: Mode }).mode, mode = server.pass?.(want);
      asked.push(want);
      return route.fulfill({ json: { pass: 'P'.repeat(43), expiresAt: Date.now() + 60_000, ...(mode ? { mode } : {}) } });
    }
    return saves(route, path, request);
  } });
  await seedPage(page, { preset: PRESETS.twoProfilesAccount });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dist-cloud/index.html');
  await settleHome(page);
  const read = page.waitForResponse('**/api/leaderboard*');
  await openPlay(page);
  await read;
  await expect(page.locator('#oc-ranked')).toBeEnabled();
  return { asked, sockets: () => sockets };
}
const board = (page: Page) => page.locator('#m-ranked');
const repeats = (asked?: Mode): Mode => asked ?? 'classic';
const openBoard = async (page: Page): Promise<void> => { await clickTile(page, '#oc-ranked'); await expect(board(page)).toBeVisible(); };
/** By key: a view change after a pointer press moves no focus into the new view (`keyboard-nav.ts`). */
const openByKey = async (page: Page): Promise<void> => { await (await showTile(page, '#oc-ranked')).focus(); await page.keyboard.press('Enter'); await expect(page.locator('#rk-classic')).toBeFocused(); };

const CLOSE: Record<string, (page: Page) => Promise<unknown>> = { 'the X': page => page.click('#rk-back'), Escape: page => page.keyboard.press('Escape'), 'browser Back': page => page.goBack() };
for (const [name, close] of Object.entries(CLOSE)) {
  test(`${name} closes the board to the play screen, with the focus on the Ranked tile @desktop @mobile`, async ({ page }) => {
    const server = await boot(page, { board: 'both', pass: repeats });
    await openByKey(page);
    await expect(page).toHaveURL(/#\/play\/ranked$/);
    await expect(page.locator('#rk-turbo .rk-rule')).toContainText('10');
    await close(page);
    await expect(board(page)).toBeHidden();
    await expect(page.locator('#m-sub')).toBeVisible();
    await expect(page.locator('#oc-ranked')).toBeFocused();
    expect(server.asked).toEqual([]);
  });
}

test('pad only: A opens the board and B closes it; right and A start the Turbo search @desktop', async ({ page }) => {
  const pad = await installMenuPad(page);
  const server = await boot(page, { board: 'both', pass: repeats });
  await (await showTile(page, '#oc-ranked')).focus();
  await pad.tap(0);
  await expect(page.locator('#rk-classic')).toBeFocused();
  await pad.tap(1);
  await expect(page.locator('#oc-ranked')).toBeFocused();
  await pad.tap(0);
  await expect(page.locator('#rk-classic')).toBeFocused();
  await pad.tap(15);
  await expect(page.locator('#rk-turbo')).toBeFocused();
  await pad.tap(0);
  await expect(page.locator('#os-title')).toContainText('Turbo');
  expect(server.asked).toEqual(['turbo']);
});

test('one press starts the search in the mode; a cancelled search returns to the tile it came from @desktop @mobile', async ({ page }) => {
  const server = await boot(page, { board: 'both', pass: repeats });
  await openByKey(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.locator('#os-title')).toContainText('Turbo');
  await expect.poll(server.sockets).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(board(page)).toBeVisible();
  await expect(page.locator('#rk-turbo')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#oc-ranked')).toBeFocused();
  expect(server.asked).toEqual(['turbo']);
});

test('a server without Turbo: says so, searches nothing and offers Classic @desktop @mobile', async ({ page }) => {
  const server = await boot(page, { board: 'both', pass: () => undefined });
  await openBoard(page);
  await page.click('#rk-turbo');
  await expect(page.locator('#os-classic')).toBeVisible();
  expect(server.sockets()).toBe(0);
  await page.click('#os-classic');
  await expect.poll(server.sockets).toBeGreaterThan(0);
  await expect(page.locator('#os-title')).toHaveText(/Ranked/);
  expect(server.asked).toEqual(['turbo', 'classic']);
});

test('one ranked mode: the tile starts the search at once, without a name and without a mode in the request @desktop @mobile', async ({ page }) => {
  const server = await boot(page, { board: 'one', pass: () => undefined });
  await clickTile(page, '#oc-ranked');
  await expect(page.locator('#os-title')).toHaveText('Looking for a Ranked opponent …');
  await expect.poll(server.sockets).toBeGreaterThan(0);
  expect(server.asked).toEqual([undefined]);
  await expect(board(page)).toBeHidden();
  await page.click('#os-back');
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#oc-ranked')).toBeFocused();
});

test('no leaderboard reply: the pass names the mode, so the board opens in place of a search @desktop', async ({ page }) => {
  const server = await boot(page, { board: 'down', pass: repeats });
  await clickTile(page, '#oc-ranked');
  await expect(board(page)).toBeVisible();
  expect(server.sockets()).toBe(0);
  await page.goBack();   // the board took the place of the ended search in the history
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-online')).toBeHidden();
  await expect(page.locator('#oc-ranked')).toBeFocused();
});

for (const [width, height] of [[390, 844], [844, 390], [1280, 800], [320, 568]] as const) {
  test(`both tiles stand side by side inside the board at ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await boot(page, { board: 'both', pass: repeats });
    await openBoard(page);
    await page.mouse.move(0, 0);   // a tile under the mouse stands 3 px higher
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const [card, classic, turbo] = [await box('#cardwrap .card, #cardwrap'), await box('#rk-classic'), await box('#rk-turbo')];
    expect(Math.abs(classic.y - turbo.y)).toBeLessThan(1);
    expect(Math.abs(classic.height - turbo.height)).toBeLessThan(1);
    expect(classic.x).toBeGreaterThanOrEqual(card.x);
    expect(turbo.x + turbo.width).toBeLessThanOrEqual(card.x + card.width);
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#m-ranked :is(.mode-name,.rk-rule,.rk-lead)')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
