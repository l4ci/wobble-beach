import { clickTile } from '../support/play-panel';
import { MOVES_STANDARD } from '../../src/config/moves';
import { expect, type Browser, type Page } from '@playwright/test';
import { playFirstMatch } from '../support/first-match';
import { appUrl, closeOpenedPages, openApp, type Side } from './online-player';
import { test } from './signaling';

test.afterEach(closeOpenedPages);

// #2982: crouch, spike and dive between two browsers. `dist-cloud`, because only a build with a server asks what the server has.
const server = async (page: Page): Promise<void> => { await page.route('**/playtest', route => route.fulfill({ json: { votes: true, online: true } })); };
const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
const playing = async (...pages: Page[]) => { for (const p of pages) await expect.poll(() => phase(p), { timeout: 30_000 }).toBe('playing'); };
const state = (page: Page) => page.evaluate(() => {
  const s = window.__wbDebug!.session(), o = s.online;
  return { side: o.side, seed: o.seed, ticks: o.runner?.ticks ?? 0, end: o.endReason, moves: o.rules.moves ?? null, inMoves: s.match.blobs.map(b => !!b.mv) };
});
/** Collects what each blob did on this page, also of the other player. */
const record = (page: Page) => page.evaluate(() => {
  const did = { crouch: [false, false], dive: [false, false], spike: [false, false] };
  (window as unknown as { did: typeof did }).did = did;
  setInterval(() => window.__wbDebug!.session().match.blobs.forEach((b, i) => {
    if ((b.mv?.low ?? 0) > 0) did.crouch[i] = true;
    if ((b.mv?.diveT ?? 0) > 0) did.dive[i] = true;
    if ((b.mv?.cool ?? 0) > 0) did.spike[i] = true;
  }), 16);
});
const did = (page: Page) => page.evaluate(() => (window as unknown as { did: Record<'crouch' | 'dive' | 'spike', boolean[]> }).did);
/**
 * Runs, jumps twice, crouches and dives in turn, until the page closes. One loop per page: a second one 1.3 to 1.5 s behind
 * the first jumps just before each dive of the other, and a dive needs the ground (#3112).
 */
const play = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { plays?: true };
  if (w.plays) return;
  w.plays = true;
  const key = (type: string, code: string, k: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true }));
  const tap = (code: string, k: string, at: number, ms = 60) => { setTimeout(() => key('keydown', code, k), at); setTimeout(() => key('keyup', code, k), at + ms); };
  const round = () => { tap('KeyS', 's', 0, 300); tap('KeyD', 'd', 600, 400); tap('KeyS', 's', 700); tap('KeyS', 's', 820); tap('KeyW', 'w', 1700); tap('KeyW', 'w', 1950); tap('KeyA', 'a', 2300, 300); };
  round(); setInterval(round, 2800);
});
const open = async (browser: Browser, name: string, nth: number): Promise<Side> => {
  const side = await openApp(browser, name, nth, {}, 'dist-cloud', server);
  await playFirstMatch(side.page);
  return side;
};
const card = async (page: Page) => { await page.click('#m-news-icon'); await page.click('#m-news-playtest'); await expect(page.locator('#pt-quick')).toBeVisible(); };
async function bothMove(...pages: Page[]): Promise<void> {
  for (const p of pages) { await record(p); await play(p); }
  const all = { crouch: [true, true], dive: [true, true], spike: [true, true] };
  for (const p of pages) await expect.poll(() => did(p), { timeout: 30_000 }).toEqual(all);
  const from = (await state(pages[0]!)).ticks;
  await expect.poll(async () => (await state(pages[0]!)).ticks - from, { timeout: 30_000 }).toBeGreaterThan(300);
  for (const p of pages) expect(await state(p)).toMatchObject({ end: null, moves: MOVES_STANDARD });
}

test('a playtest search meets only playtest players, both see every move, and a closed page comes back to it', async ({ browser }) => {
  test.setTimeout(180_000);
  const [a, b, other] = await Promise.all([open(browser, 'Anna', 0), open(browser, 'Ben', 3), open(browser, 'Cem', 1)]);
  await other.page.click('#m-playbig'); await clickTile(other.page, '#oc-quick');
  await expect(other.page.locator('#os-title')).toBeVisible();
  await card(a.page); await a.page.click('#pt-quick');
  await expect(a.page.locator('#os-title')).toBeVisible();
  await card(b.page); await b.page.click('#pt-quick');
  await playing(a.page, b.page);
  expect(await phase(other.page)).not.toBe('playing');
  await bothMove(a.page, b.page);

  const before = await state(b.page), context = b.page.context();
  await expect.poll(() => b.page.evaluate(() => JSON.parse(localStorage.getItem('bv.onlineReturn.v1') ?? 'null')?.room?.check?.tick ?? 0), { timeout: 15_000 }).toBeGreaterThan(0);
  await b.page.close();
  const back = await context.newPage();
  await server(back); await back.goto(appUrl('dist-cloud'));
  await back.locator('[data-open-match]:visible [data-om-continue]').click();
  await playing(back, a.page);
  expect(await state(back)).toMatchObject({ seed: before.seed, side: before.side, moves: MOVES_STANDARD });
  await bothMove(a.page, back);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('a friend joins a playtest room by its code, without opening the card, and plays with the moves', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = await Promise.all([open(browser, 'Anna', 0), open(browser, 'Ben', 3)]);
  await card(a.page); await a.page.click('#pt-friend');
  await expect(a.page.locator('#os-code')).toHaveText(/^\w{4,}$/);
  const code = await a.page.locator('#os-code').textContent();
  await b.page.goto(`${appUrl('dist-cloud')}&room=${code}`);
  await expect(b.page.locator('#os-rules')).toContainText('Playtest');
  await a.page.locator('#os-start').click({ timeout: 30_000 });
  await playing(a.page, b.page);
  await bothMove(a.page, b.page);
  expect([...a.errors, ...b.errors]).toEqual([]);
});
