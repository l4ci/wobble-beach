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
  await v.click('#m-playbig');
  await expect(v.locator('#live-strip small')).toHaveText('Gerade läuft kein Match');
  await v.click('#live-strip');
  await expect(v.locator('#wl-none .st-none')).toHaveText('Gerade läuft kein Match');

  await host.page.click('#m-playbig'); await host.page.click('#oc-quick');
  await expect(host.page.locator('#os-title')).toBeVisible();
  await guest.page.click('#m-playbig'); await guest.page.click('#oc-quick');
  for (const s of [host, guest]) await expect.poll(() => s.page.evaluate(() => window.__wbDebug!.online.phase), { timeout: 30_000 }).toBe('playing');
  await play(host.page, 0); await play(guest.page, 5);
  for (const s of [host, guest]) await expect(s.page.locator('#match-viewers')).toBeHidden();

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
  // Both players see the same number, from their own server connection.
  for (const s of [host, guest]) await expect(s.page.locator('#match-viewers b')).toHaveText('1');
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
  for (const s of [host, guest]) await expect(s.page.locator('#match-viewers')).toBeHidden();
  await expect(v.locator('#wv-end')).toBeVisible({ timeout: 25_000 });
  await expect(v.locator('#wv-end-title')).toHaveText('Match beendet');
  expect(await saved()).toBe(before);
  await v.click('#wv-list');
  await expect(v.locator('#m-watch')).toHaveJSProperty('hidden', false);
  expect(viewer.errors).toEqual([]);
});

/** Closes only the signalling socket of a page, as a proxy or a network change does; the direct link of the match stays. */
const loseSignal = (page: Page) => page.evaluate(() => { for (const s of Reflect.get(window, '__signals') as WebSocket[]) s.close(); });
const keepSignals = async (page: Page) => { await page.addInitScript(() => {
  const open: WebSocket[] = [];
  Reflect.set(window, '__signals', open);
  window.WebSocket = class extends WebSocket { constructor(url: string | URL, protocols?: string | string[]) { super(url, protocols); if (String(url).endsWith('/signal')) open.push(this); } };
}); };

// #2895 slice 2: the spectator stays for the rematch, and the second player goes on with the inputs when the first one's connection to the server is lost.
test('a spectator follows the rematch, also when the player who sends the inputs loses the server', async ({ browser }) => {
  test.setTimeout(150_000);
  const [host, guest, viewer] = await Promise.all([openApp(browser, 'Anna', 0, {}, 'dist', keepSignals), openApp(browser, 'Ben', 3), openApp(browser, 'Cleo', 1)]);
  await Promise.all([host, guest, viewer].map(s => playFirstMatch(s.page)));
  const v = viewer.page, phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
  await host.page.click('#m-playbig'); await host.page.click('#oc-quick');
  await expect(host.page.locator('#os-title')).toBeVisible();
  await guest.page.click('#m-playbig'); await guest.page.click('#oc-quick');
  for (const s of [host, guest]) await expect.poll(() => phase(s.page), { timeout: 30_000 }).toBe('playing');
  await play(host.page, 0); await play(guest.page, 5);
  await v.click('#m-playbig'); await v.click('#live-strip');
  await v.locator('#wl-grid [data-live] [data-live-open]').click({ timeout: 25_000 });
  await expect.poll(async () => (await watched(v))?.status, { timeout: 25_000 }).toBe('playing');

  await guest.page.keyboard.press('Escape');
  await expect(guest.page.locator('#p-main')).toHaveText('Aufgeben');
  await guest.page.click('#p-main');
  await expect(v.locator('#wv-end')).toBeVisible({ timeout: 25_000 });
  await expect(v.locator('#wv-end-text')).toHaveText('Das Match endete vorzeitig. Spielen die beiden noch einmal, siehst du auch das.');
  for (const s of [host, guest]) await s.page.click('#oe-rematch');
  for (const s of [host, guest]) await expect.poll(() => phase(s.page), { timeout: 30_000 }).toBe('playing');
  await expect(v.locator('#wv-end')).toBeHidden({ timeout: 25_000 });
  await expect.poll(async () => (await watched(v))?.status, { timeout: 25_000 }).toBe('playing');
  for (const s of [host, guest]) await expect(s.page.locator('#match-viewers b')).toHaveText('1');

  await loseSignal(host.page);
  // More than the spectator can have in hand, so these ticks come from the guest.
  const from = (await watched(v))!.tick;
  await expect.poll(async () => (await watched(v))!.tick - from, { timeout: 40_000 }).toBeGreaterThan(900);
  expect((await watched(v))!.status).not.toBe('broken');
  await expect(v.locator('#wv-end')).toBeHidden();
  for (const s of [host, guest]) expect(await phase(s.page)).toBe('playing');
  expect(viewer.errors).toEqual([]);
});
