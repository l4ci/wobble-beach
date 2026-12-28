import { expect, type Browser, type Page } from '@playwright/test';
import { playFirstMatch } from '../support/first-match';
import { appUrl, closeOpenedPages, openApp, type Side } from './online-player';
import { test } from './signaling';

test.afterEach(closeOpenedPages);

// #2964: a page of a running online match is closed or crashes, and a new page of the same device goes on with the match.
/** Runs left and right and jumps now and then, so other inputs for the same tick would show as a desync. */
const play = (page: Page, offset: number) => page.evaluate(offset => {
  const key = (type: string, code: string, k: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true }));
  let n = offset;
  setInterval(() => {
    const right = ++n % 9 < 4;
    key('keyup', right ? 'KeyA' : 'KeyD', right ? 'a' : 'd'); key('keydown', right ? 'KeyD' : 'KeyA', right ? 'd' : 'a');
    key(n % 6 === 0 ? 'keydown' : 'keyup', 'KeyW', 'w');
  }, 120);
}, offset);
const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
const state = (page: Page) => page.evaluate(() => { const s = window.__wbDebug!.session(); return { seed: s.online.seed, side: s.online.side, ticks: s.online.runner?.ticks ?? 0, end: s.online.endReason, score: [...s.match.score] }; });
const playing = async (...pages: Page[]) => { for (const p of pages) await expect.poll(() => phase(p), { timeout: 30_000 }).toBe('playing'); };
const recorded = (page: Page) => expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.onlineReturn.v1') ?? 'null')?.room?.check?.tick ?? 0), { timeout: 15_000 }).toBeGreaterThan(0);

async function pair(browser: Browser): Promise<[Side, Side]> {
  const [a, b] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3)]);
  await Promise.all([a, b].map(s => playFirstMatch(s.page)));
  await a.page.click('#m-playbig'); await a.page.click('#oc-quick');
  await expect(a.page.locator('#os-title')).toBeVisible();
  await b.page.click('#m-playbig'); await b.page.click('#oc-quick');
  await playing(a.page, b.page);
  await play(a.page, 0); await play(b.page, 5);
  return [a, b];
}
/** The page ends: `close` like a closed tab, `crash` like a dead browser process (no event reaches the page). */
async function end(page: Page, how: 'close' | 'crash'): Promise<Page> {
  const context = page.context();
  if (how === 'crash') { const gone = page.waitForEvent('crash'); void page.goto('chrome://crash').catch(() => {}); await gone; }
  await page.close();
  const next = await context.newPage();
  await next.goto(appUrl());
  return next;
}
const notice = (page: Page) => page.locator('[data-open-match]:visible');

for (const [who, how] of [[0, 'close'], [0, 'crash'], [1, 'crash']] as const) {
  test(`${who === 0 ? 'host' : 'guest'}, ${how}: the new page goes on with the same match`, async ({ browser }) => {
    test.setTimeout(120_000);
    const sides = await pair(browser), stay = sides[1 - who]!.page;
    await recorded(sides[who]!.page);
    const before = await state(sides[who]!.page);
    const back = await end(sides[who]!.page, how);
    // The other player may not even have noticed: the transport reports a silent loss after some seconds.
    await expect(notice(back)).toBeVisible();
    await expect(notice(back).locator('[data-om-line]')).toContainText(before.side === 0 ? 'Ben' : 'Anna');
    await expect(notice(back).locator('[data-om-time]')).toHaveText(/^Noch \d+ Sekunden für die Rückkehr$/);
    await notice(back).locator('[data-om-continue]').click();
    // A page asks once per link and waits 8 s for the inputs: after a crash the player who stays still has the old link, and the first request must reach the match (#2970).
    if (how === 'crash') await expect.poll(() => phase(back), { timeout: 7_000 }).toBe('playing');
    await playing(back, stay);
    await play(back, 3);
    const after = await state(back);
    expect([after.seed, after.side]).toEqual([before.seed, before.side]);
    expect(after.ticks).toBeGreaterThanOrEqual(before.ticks);
    // Both go on from the same state: ten seconds of play, checked against each other every 30 ticks.
    await expect.poll(async () => (await state(back)).ticks - after.ticks, { timeout: 40_000 }).toBeGreaterThan(600);
    for (const p of [back, stay]) expect((await state(p)).end).toBeNull();
    expect(sides[1 - who]!.errors).toEqual([]);
  });
}

test('a reload in a code match offers the way back and does not join the room as a new player; a second tab offers nothing', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3)]);
  await Promise.all([a, b].map(s => playFirstMatch(s.page)));
  await a.page.click('#m-playbig'); await a.page.click('#oc-friend');
  await a.page.locator('#ol-create').click();
  await expect(a.page.locator('#os-code')).toHaveText(/^\w{4,}$/);
  const code = await a.page.locator('#os-code').textContent();
  await b.page.goto(`${appUrl()}&room=${code}`);
  await a.page.locator('#os-start').click({ timeout: 30_000 });
  await playing(a.page, b.page);
  await recorded(b.page);
  const second = await b.page.context().newPage();
  await second.goto(appUrl());
  await expect(second.locator('#m-playbig')).toBeVisible();
  await second.waitForTimeout(1_500);   // longer than one look at the record
  await expect(notice(second)).toHaveCount(0);
  await second.close();
  await b.page.reload();
  await expect(notice(b.page)).toBeVisible();
  expect(await phase(b.page)).toBe('idle');
  await notice(b.page).locator('[data-om-continue]').click();
  await playing(a.page, b.page);
});

test('a spectator sees the match go on after the page that sends it came back', async ({ browser }) => {
  test.setTimeout(150_000);
  const viewer = await openApp(browser, 'Cleo', 1);
  await playFirstMatch(viewer.page);
  const [a, b] = await pair(browser), v = viewer.page;
  const tick = () => v.evaluate(() => { const p = window.__wbDebug!.session().replayPlayer; return p?.live && p.status === 'playing' ? p.tick : -1; });
  await v.click('#m-playbig'); await v.click('#live-strip');
  await v.locator('#wl-grid [data-live] [data-live-open]').click({ timeout: 25_000 });
  await expect.poll(tick, { timeout: 25_000 }).toBeGreaterThan(0);
  await recorded(a.page);
  const back = await end(a.page, 'close');
  await notice(back).locator('[data-om-continue]').click();
  await playing(back, b.page);
  const from = (await state(back)).ticks;
  await expect.poll(tick, { timeout: 40_000 }).toBeGreaterThan(from + 120);
});
