import { clickTile } from '../support/play-panel';
import { expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { playFirstMatch } from '../support/first-match';
import { closeOpenedPages, openApp, type Side } from './online-player';
import { test } from './signaling';

test.afterEach(closeOpenedPages);

/** A player whose tournament connection the spec can cut; the match connection is another one. */
interface Player extends Side { name: string; cut(): Promise<void>; block(on: boolean): void }
async function player(browser: Browser, name: string, nth: number): Promise<Player> {
  let route: WebSocketRoute | null = null, blocked = false;
  const side = await openApp(browser, name, nth, {}, 'dist', page => page.routeWebSocket(/\/tournament$/, ws => {
    if (blocked) { void ws.close(); return; }
    route = ws; ws.connectToServer();
  }));
  await playFirstMatch(side.page);
  // Each match opens one rally before its end, and the host of the match wins it.
  await side.page.evaluate(() => { window.__wbDebug!.online.setFixture('set-break'); });
  return { ...side, name, cut: async () => { await route!.close(); }, block: on => { blocked = on; } };
}
const cup = (p: { page: Page }) => p.page.locator('#m-cup');
const act = (p: { page: Page }, name: string) => p.page.locator(`#m-cup [data-act="${name}"]`);
const names = (p: Player) => cup(p).locator('.cup-place:not(.free) > b').allTextContents();

/** The first player opens a room for four; the others come through its link. */
async function openRoom([host, ...others]: Player[]): Promise<string> {
  const { page } = host!;
  await page.click('#m-playbig'); await clickTile(page, '#oc-cup');
  await expect(cup(host!)).toHaveAttribute('data-phase', 'list');
  await expect(cup(host!).locator('.empty-state .cup-none'), 'the server answered: no room is open').toBeVisible();
  await act(host!, 'create').click();
  await page.locator('#cup-places button').first().click();
  await act(host!, 'open').click();
  await expect(cup(host!)).toHaveAttribute('data-phase', 'room');
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/t\/.+/);
  const link = await page.evaluate(() => location.hash);
  for (const p of others) {
    await p.page.evaluate(hash => { location.hash = hash; }, link);
    await expect(cup(p)).toHaveAttribute('data-phase', 'room');
  }
  await expect.poll(() => names(host!)).toEqual([host!, ...others].map(p => p.name));
  return link;
}
const heading = (p: Player) => cup(p).locator('.cup-turn h3');
/** Everybody who is asked presses Ready until the tournament is over. */
async function playOut(players: Player[]): Promise<void> {
  await expect.poll(async () => {
    for (const p of players) { const ready = act(p, 'ready'), back = p.page.locator('#oe-rematch'); if (await ready.isVisible()) await ready.click({ timeout: 2000 }).catch(() => {}); else if (await back.isVisible()) await back.click({ timeout: 2000 }).catch(() => {}); }
    return Promise.all(players.map(p => cup(p).getAttribute('data-phase')));
  }, { timeout: 100_000, intervals: [500] }).toEqual(players.map(() => 'over'));
}

// #2892 AC-1, AC-5 to AC-9, AC-11, AC-12: guests only, from the tile to the podium.
test('three friends play a tournament on their own devices, from the room to the podium', async ({ browser }) => {
  test.setTimeout(180_000);
  const all = await Promise.all([player(browser, 'Anna', 0), player(browser, 'Ben', 3), player(browser, 'Cleo', 1)]), [anna, ben, cleo] = all as [Player, Player, Player];
  const link = await openRoom(all);
  await expect(act(ben, 'start')).toHaveCount(0);

  // The host's changes reach everybody.
  await act(anna, 'change').click(); await anna.page.locator('#cup-places button').nth(1).click(); await act(anna, 'save').click();
  await expect(cup(ben).locator('.cup-head b')).toHaveText('3 von 8 Plätzen');

  // Removed players may come back; banned ones may not.
  await cup(anna).locator('[data-player]', { hasText: 'Cleo' }).click(); await act(anna, 'kick').click();
  await expect(cup(cleo).locator('.cup-ended p')).toHaveText('Der Host hat dich aus dem Raum entfernt.');
  await act(cleo, 'retry').click();
  await expect(cup(cleo)).toHaveAttribute('data-phase', 'room');

  await act(anna, 'start').click();
  for (const p of all) await expect(cup(p)).toHaveAttribute('data-phase', 'running');
  const late = await player(browser, 'Dora', 2);
  await late.page.evaluate(hash => { location.hash = hash; }, link);
  await expect(cup(late).locator('.cup-ended p')).toHaveText('Das Turnier hat schon begonnen.');

  await playOut(all);
  const ends = await Promise.all(all.map(p => p.page.evaluate(() => [document.getElementById('m-title')!.textContent, document.querySelector('#m-cup .stats')!.textContent, document.querySelector('#m-cup .bracket')!.textContent])));
  expect(ends[0]![0]).toMatch(/^(Anna|Ben|Cleo) gewinnt!$/);
  expect(ends[1]).toEqual(ends[0]); expect(ends[2]).toEqual(ends[0]);
  for (const p of all) expect(p.errors, p.name).toEqual([]);
});

test('the next player becomes the host when the host leaves the room, and a banned player stays out', async ({ browser }) => {
  test.setTimeout(120_000);
  const all = await Promise.all([player(browser, 'Anna', 0), player(browser, 'Ben', 3), player(browser, 'Cleo', 1)]), [anna, ben, cleo] = all as [Player, Player, Player];
  const link = await openRoom(all), at = () => anna.page.evaluate(() => location.hash);
  // The X and the browser's Back lead from the room to the list, which keeps the place; from there the X leads to the tile.
  for (const back of [() => anna.page.click('#cup-back'), () => anna.page.goBack()]) {
    await back();
    await expect(cup(anna)).toHaveAttribute('data-phase', 'list');
    expect(await at()).toBe('#/t');
    await cup(anna).locator('.cup-room [data-room]').click();
    await expect(cup(anna)).toHaveAttribute('data-phase', 'room');
    expect(await at()).toBe(link);
  }
  await anna.page.click('#cup-back'); await act(anna, 'create').click();
  // A guest cannot open a public room.
  await expect(anna.page.locator('#cup-access')).toBeHidden();
  await anna.page.click('#cup-back');
  await expect(cup(anna)).toHaveAttribute('data-phase', 'list');
  await anna.page.click('#cup-back');
  await expect(anna.page.locator('#m-sub')).toBeVisible();
  await clickTile(anna.page, '#oc-cup'); await cup(anna).locator('.cup-room [data-room]').click();
  // Others are in the room, so the door asks first (#3257); nobody left yet.
  await act(anna, 'ask').click(); await expect(act(anna, 'stay')).toBeFocused();
  await act(anna, 'leave').click();
  await expect(anna.page.locator('#m-sub')).toBeVisible();
  await expect(cup(ben).locator('.cup-badge.host')).toHaveCount(1);
  await cup(ben).locator('[data-player]', { hasText: 'Cleo' }).click(); await act(ben, 'ban').click();
  await expect(cup(cleo).locator('.cup-ended p')).toHaveText('Der Host hat dich für diesen Raum gesperrt.');
  await cleo.page.goto('about:blank'); await cleo.page.goBack();
  await cleo.page.evaluate(hash => { location.hash = hash; }, link);
  await expect(cup(cleo).locator('.cup-ended p')).toHaveText('Der Host hat dich für diesen Raum gesperrt.');
});

test('a player whose connection breaks or whose page freezes comes back in time and plays', async ({ browser }) => {
  test.setTimeout(180_000);
  const all = await Promise.all([player(browser, 'Anna', 0), player(browser, 'Ben', 3), player(browser, 'Cleo', 1)]);
  await openRoom(all);
  await act(all[0]!, 'start').click();
  for (const p of all) await expect(cup(p)).toHaveAttribute('data-phase', 'running');
  const pair: Player[] = [];
  for (const p of all) if (/Dein nächstes Match/.test((await heading(p).textContent())!)) pair.push(p);
  expect(pair).toHaveLength(2);
  const [stays, goes] = pair as [Player, Player];

  // The connection breaks: the opponent sees it with the time that is left, and sees the return.
  goes.block(true); await goes.cut();
  await expect(cup(goes).locator('#cup-link')).toBeVisible();
  await expect(heading(stays)).toHaveText(`${goes.name} ist weg`);
  await expect(cup(stays).locator('.cup-turn p')).toHaveText(new RegExp(`Kommt ${goes.name} in (0:[0-5]\\d|1:00) nicht zurück, gewinnst du\\.`));
  goes.block(false);
  await expect(heading(stays)).toHaveText(/Dein nächstes Match/, { timeout: 15_000 });
  await expect(cup(goes).locator('#cup-link')).toBeHidden();

  // A page in the background freezes and thaws, as a locked phone does.
  const cdp = await goes.page.context().newCDPSession(goes.page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await act(stays, 'ready').click();
  await stays.page.waitForTimeout(12_000);
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await playOut(all);
});

test('a player who does not come back in time loses the match, and the opponent advances', async ({ browser }) => {
  test.setTimeout(200_000);
  const all = await Promise.all([player(browser, 'Anna', 0), player(browser, 'Ben', 3), player(browser, 'Cleo', 1)]);
  await openRoom(all);
  await act(all[0]!, 'start').click();
  for (const p of all) await expect(cup(p)).toHaveAttribute('data-phase', 'running');
  const pair: Player[] = [];
  for (const p of all) if (/Dein nächstes Match/.test((await heading(p).textContent())!)) pair.push(p);
  const [stays, goes] = pair as [Player, Player];
  await act(stays, 'ready').click();
  goes.block(true); await goes.cut();
  await expect(heading(stays)).toHaveText(`${goes.name} ist weg`);
  await expect(cup(stays).locator('.match-score', { hasText: 'kampflos' }).first()).toBeVisible({ timeout: 75_000 });
  await expect(heading(stays)).toHaveText(/Finale/);
  // Too late for that match, but not for the bracket.
  goes.block(false);
  await expect(cup(goes).locator('#cup-link')).toBeHidden({ timeout: 15_000 });
  await expect(cup(goes).locator('.match-score', { hasText: 'kampflos' }).first()).toBeVisible();
});

// The match of a tournament reconnects as every online match does: over a new link, with the same seats, and its result counts for both.
test('a tournament match goes on over a new link when the direct one breaks', async ({ browser }) => {
  test.setTimeout(120_000);
  const all = await Promise.all([player(browser, 'Anna', 0), player(browser, 'Ben', 3), player(browser, 'Cleo', 1)]);
  await openRoom(all); await act(all[0]!, 'start').click();
  for (const p of all) await expect(cup(p)).toHaveAttribute('data-phase', 'running');
  await expect.poll(async () => (await Promise.all(all.map(p => act(p, 'ready').isVisible()))).filter(Boolean).length).toBe(2);
  const pair: Player[] = [];
  for (const p of all) if (await act(p, 'ready').isVisible()) pair.push(p);
  const [a, b] = pair as [Player, Player];
  // A local link comes back within a few frames, so the page itself notes each phase it passes.
  await b.page.evaluate(() => { const seen: string[] = []; Object.assign(window, { __phases: seen }); setInterval(() => { const now = window.__wbDebug!.online.phase; if (seen.at(-1) !== now) seen.push(now); }, 5); });
  await act(a, 'ready').click(); await act(b, 'ready').click();
  await expect.poll(() => b.page.evaluate(() => window.__wbDebug!.online.phase), { intervals: [50] }).toBe('playing');
  await b.page.evaluate(() => { window.__wbDebug!.online.dropLink(); });
  for (const p of pair) await expect(p.page.locator('#match-viewers')).toBeHidden();
  for (const p of pair) await expect(p.page.locator('#oe-rematch')).toBeVisible({ timeout: 60_000 });
  expect((await b.page.evaluate(() => (window as unknown as { __phases: string[] }).__phases)).join(' ')).toMatch(/playing reconnecting (.* )?playing/);
  for (const p of pair) await p.page.locator('#oe-rematch').click();
  // Played to its end: a score stands in the bracket, no lot and no absence. The next match starts on the same pages.
  for (const p of all) await expect(cup(p).locator('.bracket .match-score').first()).toHaveText('15:0');
  await playOut(all);
  for (const p of all) expect(p.errors, p.name).toEqual([]);
});
