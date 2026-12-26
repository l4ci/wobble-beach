import { expect, type Page } from '@playwright/test';
import { playFirstMatch } from '../support/first-match';
import { closeOpenedPages, openApp } from './online-player';
import { test } from './signaling';

test.afterEach(closeOpenedPages);

/** Runs left and right and jumps now and then, so the inputs of the match change all the time. */
const play = (page: Page, offset: number) => page.evaluate(offset => {
  const key = (type: string, code: string, k: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true }));
  let n = offset;
  setInterval(() => {
    const right = ++n % 9 < 4;
    key('keyup', right ? 'KeyA' : 'KeyD', right ? 'a' : 'd'); key('keydown', right ? 'KeyD' : 'KeyA', right ? 'd' : 'a');
    key(n % 6 === 0 ? 'keydown' : 'keyup', 'KeyW', 'w');
  }, 120);
}, offset);
const watched = (page: Page) => page.evaluate(() => {
  const p = window.__wbDebug!.session().replayPlayer;
  return p?.live ? { status: p.status, tick: p.tick, waiting: p.length - p.tick } : null;
});

// #2895 AC-1, AC-2, AC-12: a guest opens a running quick match of two others from the play screen, sees it, and has the end panel when it ends.
test('a guest watches a running quick match of two others, from the strip to its end', async ({ browser }) => {
  test.setTimeout(150_000);
  const [host, guest, viewer] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3), openApp(browser, 'Cleo', 1)]);
  await Promise.all([host, guest, viewer].map(s => playFirstMatch(s.page)));
  const v = viewer.page;
  // The harness serves the app from another port than the server; players have both on one origin.
  await v.route('**/watch/matches?*', async route => { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } }); });
  await v.click('#m-playbig');
  await expect(v.locator('#live-strip small')).toHaveText('Gerade läuft kein Match');
  await v.click('#live-strip');
  await expect(v.locator('#wl-none .st-none')).toHaveText('Gerade läuft kein Match');

  await host.page.click('#m-playbig'); await host.page.click('#oc-quick');
  await expect(host.page.locator('#os-title')).toBeVisible();
  await guest.page.click('#m-playbig'); await guest.page.click('#oc-quick');
  for (const s of [host, guest]) await expect.poll(() => s.page.evaluate(() => window.__wbDebug!.online.phase), { timeout: 30_000 }).toBe('playing');
  await play(host.page, 0); await play(guest.page, 5);

  // The open list finds the match by itself.
  const card = v.locator('#wl-grid [data-live]');
  await expect(card).toHaveCount(1, { timeout: 25_000 });
  await expect(card.locator('.rp-title')).toContainText('Anna'); await expect(card.locator('.rp-title')).toContainText('Ben');
  const saved = () => v.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const before = await saved();
  await card.locator('[data-live-open]').click();
  await expect(v.locator('#m-watch-view')).toHaveJSProperty('hidden', false);
  await expect.poll(async () => (await watched(v))?.status, { timeout: 25_000 }).toBe('playing');
  await expect(v.locator('.live-pill .live-count b')).toHaveText('1');
  await expect(v.locator('#wv-status')).toBeHidden();
  // Ten seconds of play: the state is compared with the players' checksums every 2 seconds, and another state ends the watching.
  const from = (await watched(v))!.tick;
  await expect.poll(async () => (await watched(v))!.tick - from, { timeout: 30_000 }).toBeGreaterThan(600);
  expect((await watched(v))!.status).not.toBe('broken');
  expect(await v.evaluate(() => window.__wbDebug!.online.phase)).not.toBe('playing');

  // One player gives up: the match ends without a winner, about 5 seconds later for the spectator.
  await guest.page.keyboard.press('Escape');
  await expect(guest.page.locator('#p-main')).toHaveText('Aufgeben');
  await guest.page.click('#p-main');
  await expect(v.locator('#wv-end')).toBeVisible({ timeout: 25_000 });
  await expect(v.locator('#wv-end-title')).toHaveText('Match beendet');
  expect(await saved()).toBe(before);
  await v.click('#wv-list');
  await expect(v.locator('#m-watch')).toHaveJSProperty('hidden', false);
  expect(viewer.errors).toEqual([]);
});
