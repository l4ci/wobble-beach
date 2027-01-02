import { clickTile } from '../support/play-panel';
import { expect, type Browser, type Page } from '@playwright/test';
import { openWeeklyEvent, playFirstMatch } from '../support/first-match';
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
  await a.page.click('#m-playbig'); await clickTile(a.page, '#oc-quick');
  await expect(a.page.locator('#os-title')).toBeVisible();
  await b.page.click('#m-playbig'); await clickTile(b.page, '#oc-quick');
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

test('a reload in a code match offers the way back and does not join the room as a new player; a second tab offers nothing; the rematch after it starts', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3)]);
  await Promise.all([a, b].map(s => playFirstMatch(s.page)));
  await a.page.click('#m-playbig'); await clickTile(a.page, '#oc-friend');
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
  // The end screen of the page that came back shows its wish for a rematch like any other (#3296).
  await a.page.keyboard.press('Escape');
  await a.page.locator('#p-main').click();
  for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('ended');
  await b.page.locator('#oe-rematch').click();
  await expect(b.page.locator('#oe-rematch')).toBeDisabled();
  await expect(b.page.locator('#oe-rematch')).toHaveText('Warte auf Gegner …');
  await a.page.locator('#oe-rematch').click();
  await playing(a.page, b.page);
});

test('a spectator sees the match go on after the page that sends it came back', async ({ browser }) => {
  test.setTimeout(150_000);
  const viewer = await openApp(browser, 'Cleo', 1);
  await playFirstMatch(viewer.page);
  const [a, b] = await pair(browser), v = viewer.page;
  const tick = () => v.evaluate(() => { const p = window.__wbDebug!.session().replayPlayer; return p?.live && p.status === 'playing' ? p.tick : -1; });
  await v.click('#m-replays1'); await v.click('#watch-tab-live');
  await v.locator('#wl-grid [data-live] [data-live-open]').click({ timeout: 25_000 });
  await expect.poll(tick, { timeout: 25_000 }).toBeGreaterThan(0);
  await recorded(a.page);
  const back = await end(a.page, 'close');
  await notice(back).locator('[data-om-continue]').click();
  await playing(back, b.page);
  const from = (await state(back)).ticks;
  await expect.poll(tick, { timeout: 40_000 }).toBeGreaterThan(from + 120);
});

test('a match of the weekly event goes on after a crash, as the same event', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3)]);
  await Promise.all([a, b].map(s => playFirstMatch(s.page)));
  for (const { page } of [a, b]) {
    await openWeeklyEvent(page);
    await page.click('#weekly-event-quick');
  }
  await playing(a.page, b.page);
  await play(a.page, 0); await play(b.page, 5);
  await recorded(b.page);
  const event = (page: Page) => page.evaluate(() => { const { playlist, rules } = window.__wbDebug!.session().online; return { week: playlist?.weekId, id: playlist?.eventId, rules }; });
  const before = await event(b.page);
  expect(before.id).toBeTruthy();
  const back = await end(b.page, 'crash');
  await notice(back).locator('[data-om-continue]').click();
  await playing(back, a.page);
  expect(await event(back)).toEqual(before);
  await play(back, 3);
  const { ticks } = await state(back);
  await expect.poll(async () => (await state(back)).ticks - ticks, { timeout: 30_000 }).toBeGreaterThan(300);
  for (const p of [back, a.page]) expect((await state(p)).end).toBeNull();
});

test('a match of a tournament goes on after a reload and after a closed tab, and stays the same match of the bracket', async ({ browser }) => {
  test.setTimeout(180_000);
  const all = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3), openApp(browser, 'Cleo', 1)]);
  await Promise.all(all.map(s => playFirstMatch(s.page)));
  const host = all[0]!.page, act = (page: Page, name: string) => page.locator(`#m-cup [data-act="${name}"]`);
  await host.click('#m-playbig'); await clickTile(host, '#oc-cup'); await act(host, 'create').click();
  await host.locator('#cup-places button').first().click(); await act(host, 'open').click();
  await expect.poll(() => host.evaluate(() => location.hash)).toMatch(/^#\/t\/.+/);
  const link = await host.evaluate(() => location.hash);
  for (const { page } of all.slice(1)) { await page.evaluate(hash => { location.hash = hash; }, link); await expect(page.locator('#m-cup')).toHaveAttribute('data-phase', 'room'); }
  await act(host, 'start').click();
  const asked = async () => (await Promise.all(all.map(async s => (await act(s.page, 'ready').isVisible() ? s.page : null)))).filter(p => p !== null);
  await expect.poll(async () => (await asked()).length).toBe(2);
  const [stay, goes] = await asked() as [Page, Page], third = all.find(s => s.page !== stay && s.page !== goes)!.page;
  await act(stay, 'ready').click(); await act(goes, 'ready').click();
  await playing(stay, goes);
  await play(stay, 0); await play(goes, 5);
  await recorded(goes);
  const { seed, side } = await state(goes);
  let page = goes;
  for (const how of ['reload', 'close'] as const) {
    if (how === 'reload') await page.reload(); else page = await end(page, 'close');
    // The tournament comes back on its own, and the way into the match stands where the bracket asks for the next step.
    const card = page.locator('#cup-return [data-open-match]');
    await expect(card.locator('[data-om-time]')).toHaveText(/^Noch \d+ Sekunden für die Rückkehr$/, { timeout: 15_000 });
    await expect(page.locator('#cup-top')).toBeHidden();
    await card.locator('[data-om-continue]').click();
    await playing(page, stay);
    expect(await state(page)).toMatchObject({ seed, side, end: null });
    await play(page, 3);
    await recorded(page);
  }
  // For the others the same match still runs: no result, no repeat.
  await expect(third.locator('#m-cup .cup-live')).toHaveCount(1);
  await expect(third.locator('#m-cup .match-score')).toHaveCount(0);
});
