import { seedPage } from './boot-page';
import { expect, test, type Page, type WebSocketRoute } from '../support/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { collectErrors } from '../support/page-errors';
import { ReplayStore } from '../../src/storage/replay-store';
import { finishedReplays } from './replay-viewer-helpers';
import { SIM_VERSION } from '../../src/sim/version';
import type { TourMatchView } from '@wobble/shared/protocol';

// #2895 in the built game: the list and the socket of the server are played by the test, everything else is the real wiring.
const look = (name: string) => ({ name, country: 'DE', color: 'Orange', ball: 'ball:logo', skin: { id: 'bumps', parts: [] } });
const match = (id: string) => ({ id, kind: 'quick', score: [0, 0], viewers: 1, full: false, looks: [look('Anna'), look('Ben')] });

/** Returns once the main menu has the answer of the list, so Watch has its matches; with `late` the test answers itself, and Purist asks for none. `list`: the matches or a status; `socket`: what the server does once a spectator names a match. */
async function boot(page: Page, options: { list?: () => Promise<object[] | number>; socket?: (ws: WebSocketRoute) => void; hash?: string; late?: boolean; search?: string; purist?: boolean; saved?: Record<string, string> } = {}) {
  const errors = collectErrors(page, m => /ERR_FAILED|WebSocket/.test(m.text())), opened: string[] = [];
  await page.route('**/watch/matches?sim=*', async route => {
    const got = await (options.list ?? (async () => [match('m1'), match('m2'), match('m3')]))();
    await route.fulfill(typeof got === 'number' ? { status: got, json: {} } : { json: { running: got.length, matches: got } });
  });
  await page.routeWebSocket(/\/watch$/, ws => { ws.onMessage(raw => { opened.push((JSON.parse(String(raw)) as { id: string }).id); options.socket?.(ws); }); });
  await seedPage(page, { preset: { ...(options.purist ? PRESETS.playerPurist : PRESETS.player), ...options.saved } });
  const answered = options.late || options.purist ? null : page.waitForResponse('**/watch/matches?sim=*').then(r => r.finished());
  await page.goto(`/dist/de/index.html${options.search ?? ''}${options.hash ?? ''}`);
  await answered;
  await finishAnimations(page);
  return { errors, opened };
}
const shown = (page: Page, id: string) => expect(page.locator(id)).toHaveJSProperty('hidden', false);
const openWatch = async (page: Page) => { await page.click('#m-replays1'); await shown(page, '#m-replays'); };
const open = async (page: Page, id: string) => { await page.locator(`[data-live="${id}"] [data-live-open]`).click(); await shown(page, '#m-watch-view'); };

test('a match that ended before its data came shows the end panel @desktop @mobile', async ({ page }) => {
  const { errors } = await boot(page, { socket: ws => { ws.send(JSON.stringify({ t: 'error', code: 'not-found' })); } });
  await openWatch(page); await open(page, 'm1');
  await expect(page.locator('#wv-end-title')).toHaveText('Nicht mehr live');
  await expect(page.locator('#wv-status')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a connection that fails at once offers Retry, and says so again when it fails again @desktop', async ({ page }) => {
  const { opened } = await boot(page, { socket: ws => { void ws.close(); } });
  await openWatch(page); await open(page, 'm1');
  for (let tries = 1; tries <= 3; tries++) {
    await expect(page.locator('#wv-end-title')).toHaveText('Verbindung verloren');
    await expect.poll(() => opened.length).toBe(tries);
    if (tries < 3) await page.click('#wv-retry');
  }
});

test('one X leaves the list after any number of matches, and Back opens none that is over @desktop @mobile', async ({ page }) => {
  await boot(page, { socket: ws => { ws.send(JSON.stringify({ t: 'end', reason: 'unavailable' })); } });
  await openWatch(page);
  for (const [id, way] of [['m1', '#wv-list'], ['m2', '#wv-back'], ['m3', '#wv-list']] as const) {
    await open(page, id); await expect(page.locator('#wv-end')).toBeVisible();
    // The panel covers the corner, so the X is pressed as Escape does it.
    await page.locator(way).dispatchEvent('click'); await shown(page, '#m-replays');
  }
  await expect(page).toHaveURL(/#\/watch$/);
  await page.click('#m-replays-back'); await shown(page, '#m-step1');
  await openWatch(page); await shown(page, '#m-replays');
  await open(page, 'm1'); await page.click('#wv-list'); await shown(page, '#m-replays');
  await page.goBack(); await shown(page, '#m-step1');
  await page.goForward(); await shown(page, '#m-replays');
  await page.goForward(); await shown(page, '#m-replays');
  await page.click('#m-replays-back'); await shown(page, '#m-step1');
});

test('a match without a free place leads back to the list with its notice, one X from the main menu @desktop', async ({ page }) => {
  await boot(page, { socket: ws => { ws.send(JSON.stringify({ t: 'error', code: 'full' })); } });
  await openWatch(page);
  await page.locator('[data-live="m1"] [data-live-open]').click();
  await expect(page.locator('#wl-full')).toBeVisible();
  await page.click('#m-replays-back'); await shown(page, '#m-step1');
});

function savedReplays(): Record<string, string> {
  const saved: Record<string, string> = {};
  const store = new ReplayStore({ get: key => saved[key] ?? null, set: (key, value) => { saved[key] = value; }, remove: key => { delete saved[key]; } });
  for (const doc of finishedReplays()) store.save(doc);
  return saved;
}
const tabs = (page: Page) => page.locator('#watch-tabs'), own = (page: Page) => page.locator('#rp-own'), live = (page: Page) => page.locator('#wl-live');

test('Watch opens on Live while a match runs, from every address it had, and Replays is one tap away (#3081) @desktop @mobile', async ({ page }) => {
  await boot(page); await openWatch(page);
  await expect(page.locator('#m-title')).toHaveText('Zuschauen'); await expect(page).toHaveURL(/#\/watch$/);
  await expect(page.locator('#watch-tab-live')).toHaveAttribute('aria-selected', 'true'); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('3');
  await expect(page.locator('#wl-grid [data-live]')).toHaveCount(3); await expect(own(page)).toBeHidden();
  await page.click('#watch-tab-replays'); await expect(own(page)).toBeVisible(); await expect(live(page)).toBeHidden();
  for (const hash of ['#/watch', '#/replays', '#/watch/match']) {
    await page.goto('about:blank'); await page.goto(`/dist/de/index.html${hash}`); await shown(page, '#m-replays'); await expect(page).toHaveURL(/#\/watch$/);
    await expect(page.locator('#wl-grid [data-live]')).toHaveCount(3); await expect(page.locator('#watch-tab-live')).toHaveAttribute('aria-selected', 'true');
    await expect(live(page)).toBeVisible(); await expect(own(page)).toBeHidden();
  }
});

test('a late answer does not change the tab under the player (#3081) @desktop', async ({ page }) => {
  let release = (): void => {};
  const late = new Promise<void>(resolve => { release = resolve; });
  await boot(page, { hash: '#/watch', late: true, list: async () => { await late; return [match('m1')]; } });
  await shown(page, '#m-replays'); await expect(own(page)).toBeVisible();   // one second without an answer
  release(); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('1');
  await expect(own(page)).toBeVisible(); await expect(page.locator('#watch-tab-replays')).toHaveAttribute('aria-selected', 'true');
});

test('a cold load shows the loading line until the first answer, and a tab the player picked stays (#3081) @desktop', async ({ page }) => {
  await page.clock.install();
  let release = (): void => {};
  const answer = () => new Promise<object[]>(resolve => { release = () => resolve([match('m1')]); });
  await boot(page, { hash: '#/watch', late: true, list: answer }); await shown(page, '#m-replays');
  await expect(page.locator('#wl-none [role="status"]')).toBeVisible(); await expect(own(page)).toBeHidden();
  await page.click('#watch-tab-live'); await page.clock.runFor(1500);
  await expect(live(page)).toBeVisible();
  release(); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('1'); await expect(live(page)).toBeVisible();
});

test('a stale match address opens Live also when no match runs, a replay address without its replay opens Replays (#3081) @desktop', async ({ page }) => {
  await boot(page, { hash: '#/watch/match', list: async () => [] }); await shown(page, '#m-replays');
  await expect(page.locator('#wl-none')).toContainText('Gerade läuft kein Match'); await expect(own(page)).toBeHidden();
  await page.unrouteAll(); await page.goto('about:blank');
  await boot(page, { hash: '#/replays/view' }); await shown(page, '#m-replays'); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('3');
  await expect(own(page)).toBeVisible();
});

test('a short loss of the connection leads back to the tab the player had (#3081) @desktop', async ({ page, context }) => {
  await boot(page); await openWatch(page);
  await context.setOffline(true); await expect(own(page)).toBeVisible();
  await context.setOffline(false); await expect(page.locator('#wl-grid [data-live]')).toHaveCount(3); await expect(live(page)).toBeVisible();
  await page.click('#watch-tab-replays');
  await context.setOffline(true); await expect(tabs(page)).toBeHidden();
  await context.setOffline(false); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('3'); await expect(own(page)).toBeVisible();
});

test('what the player opens on a replay without a connection stays when it returns (#3081) @desktop', async ({ page, context }) => {
  const saved = savedReplays();
  await boot(page, { saved }); await openWatch(page);
  // The open menu holds the Replays tab: what it offers opens in the part the player looks at.
  await context.setOffline(true); await page.click('#rp-more-0');
  await context.setOffline(false); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('3'); await expect(own(page)).toBeVisible();
  await page.click('.popup-menu [data-entry="delete"]'); await expect(page.locator('#rp-acts-0')).toBeVisible();
  await context.setOffline(true); await context.setOffline(false);
  await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('3'); await expect(page.locator('#rp-acts-0')).toBeVisible();
});

test('the large match stays until it ends, then the next one moves up with the focus; a new one goes below, a full one says so (#3261) @desktop', async ({ page }) => {
  let list = [match('m1'), match('m2'), match('m3')];
  await page.clock.install();
  await boot(page, { list: async () => list }); await openWatch(page);
  const ids = () => page.locator('#wl-grid [data-live]').evaluateAll(cards => cards.map(c => (c as HTMLElement).dataset.live));
  const large = page.locator('#wl-grid .rp-card:not(.rp-row)');
  await expect(large).toHaveAttribute('data-live', 'm1');
  await page.locator('[data-live="m2"] [data-live-open]').focus();
  list = [match('m4'), { ...match('m3'), full: true, viewers: 9 }, match('m2'), match('m1')];
  await page.clock.runFor(11_000);
  await expect.poll(ids).toEqual(['m1', 'm2', 'm3', 'm4']);
  await expect(page.locator('.rp-row[data-full]')).toHaveAttribute('data-live', 'm3');
  await expect(page.locator('[data-live="m3"] [data-live-full]')).toBeVisible();
  await expect(page.locator('[data-live="m3"] [data-live-open]')).toBeHidden();
  await expect(page.locator('[data-live="m2"] [data-live-open]')).toBeFocused();
  list = [match('m4'), match('m3'), match('m2')];
  await page.clock.runFor(11_000);
  await expect(large).toHaveAttribute('data-live', 'm2');
  await expect(page.locator('[data-live="m2"] [data-live-open]')).toBeFocused();
  expect(await ids()).toEqual(['m2', 'm3', 'm4']);
});

for (const [name, purist, times] of [['Purist mode never asks for live matches', true, 0], ['a server without live watching is asked once', false, 1]] as const) test(`on the main menu ${name} (#3081) @desktop`, async ({ page }) => {
  let asked = 0;
  await page.clock.install();
  await boot(page, { purist, list: async () => { asked++; return 404; } }); await shown(page, '#m-step1');
  for (let i = 0; i < 3; i++) await page.clock.fastForward(61_000);
  expect(asked).toBe(times);
});

test('leaving Watch another way than back forgets the card it was left from (#3081) @desktop', async ({ page }) => {
  await boot(page, { saved: savedReplays() }); await openWatch(page); await page.click('#watch-tab-replays');
  await page.locator('[data-replay-open]').first().click(); await shown(page, '#m-replay-viewer');
  await page.evaluate(() => { location.hash = '#/credits'; }); await shown(page, '#m-credits');
  await page.evaluate(() => { location.hash = '#/watch'; }); await shown(page, '#m-replays');
  await expect(live(page)).toBeVisible(); await expect(page.locator('[data-replay-open]').first()).not.toBeFocused();
});

test('without live watching or a connection there are only the replays, without tabs (#3081) @desktop', async ({ page, context }) => {
  await boot(page, { list: async () => 404 }); await openWatch(page);
  await expect(tabs(page)).toBeHidden(); await expect(own(page)).toBeVisible();
  await page.unrouteAll(); await page.goto('about:blank');
  await boot(page); await openWatch(page); await expect(live(page)).toBeVisible();
  await context.setOffline(true); await expect(tabs(page)).toBeHidden(); await expect(live(page)).toBeHidden(); await expect(own(page)).toBeVisible();
  await context.setOffline(false); await expect(page.locator('#watch-tab-live .tab-count')).toHaveText('3');
});

test('a list that cannot be loaded offers a retry on the Live tab (#3081) @desktop', async ({ page }) => {
  let status: object[] | number = 500;
  await boot(page, { list: async () => status }); await openWatch(page); await page.click('#watch-tab-live');
  await expect(page.locator('#wl-none')).toContainText('Gerade nicht erreichbar');
  status = []; await page.click('#wl-retry');
  await expect(page.locator('#wl-none')).toContainText('Gerade läuft kein Match'); await expect(page.locator('#watch-tab-live .tab-count')).toBeHidden();
});

test('Back from a live match shows its tab with the focus on its card, or on the X once that match is gone (#3081) @desktop', async ({ page }) => {
  let list = [match('m1'), match('m2')];
  await boot(page, { list: async () => list, socket: ws => { ws.send(JSON.stringify({ t: 'end', reason: 'unavailable' })); } });
  await openWatch(page); await open(page, 'm2');
  await page.goBack(); await shown(page, '#m-replays');
  const opener = page.locator('[data-live="m2"] [data-live-open]');
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter'); await shown(page, '#m-watch-view'); await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  list = [match('m1')];
  await expect(page.locator('[data-live="m2"]')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('#m-replays-back')).toBeFocused();
});

test('Back from a replay shows the Replays tab with the focus on its card, also while a match runs (#3081) @desktop', async ({ page }) => {
  await boot(page, { saved: savedReplays() }); await openWatch(page); await expect(live(page)).toBeVisible();
  await page.click('#watch-tab-replays');
  const opener = page.locator('[data-replay-open]').nth(1);
  for (const back of [() => page.click('#replay-close'), () => page.goBack()]) {
    await opener.click(); await shown(page, '#m-replay-viewer');
    await back(); await shown(page, '#m-replays');
    await expect(page.locator('#watch-tab-replays')).toHaveAttribute('aria-selected', 'true'); await expect(opener).toBeFocused();
  }
});

test('after the way home from a watched match Watch starts anew (#3081) @desktop', async ({ page }) => {
  await boot(page, { list: async () => [match('m1')], socket: ws => { ws.send(JSON.stringify({ t: 'end', reason: 'unavailable' })); } });
  await openWatch(page); await open(page, 'm1');
  await page.click('#wv-menu'); await shown(page, '#m-step1');
  await openWatch(page); await expect(page.locator('[data-live-open]')).not.toBeFocused();
});

test('Purist mode hides Watch (#3081) @desktop', async ({ page }) => {
  await boot(page, { purist: true });
  await expect(page.locator('#m-replays1')).toBeHidden();
  await page.evaluate(() => { location.hash = '#/watch'; });
  await expect(page.locator('#toast.show')).toBeVisible(); await shown(page, '#m-step1');
});

test('a match alone stands in the middle, and its score has room at the colon @desktop @mobile', async ({ page }) => {
  await boot(page, { list: async () => [match('m1')] });
  await openWatch(page); await shown(page, '#m-replays');
  await finishAnimations(page);
  const at = await page.locator('[data-live="m1"]').evaluate(card => {
    const middle = (e: Element): number => { const r = e.getBoundingClientRect(); return r.x + r.width / 2; };
    const score = card.querySelector('.rp-score')!, digit = document.createRange(), colon = score.querySelector('i');
    digit.selectNodeContents(score.firstChild!);
    return { off: Math.abs(middle(card) - middle(card.parentElement!)), text: score.textContent, gap: colon ? colon.getBoundingClientRect().x - digit.getBoundingClientRect().right : 0 };
  });
  expect(at.text).toBe('0:0');
  expect(at.off).toBeLessThan(2);
  // The outline of the digits is 3 px wide on each side.
  expect(at.gap).toBeGreaterThan(6);
});

// The bracket of a tournament between devices (AC-4): the test plays its server too.
const TOKEN = 'room-token-room-token', NAMES = ['Anna', 'Ben', 'Cem', 'Dan'], /** One set, standard rules. */ RULES = `1000${'0'.repeat(15)}`;
const none: TourMatchView = { st: 'wait', ready: [false, false], left: 0, score: [0, 0], sets: [0, 0], winner: null, how: null, again: false };
const won: TourMatchView = { ...none, st: 'done', score: [15, 9], sets: [1, 0], winner: 0, how: 'played' }, runs: TourMatchView = { ...none, st: 'live', score: [4, 2] };
/** Anna has won her semi-final and waits for the winner of the other one, which runs. */
async function bracket(page: Page, socket?: (ws: WebSocketRoute) => void, search?: string) {
  let room: WebSocketRoute | null = null;
  await page.route('**/tournament/pass', route => route.fulfill({ status: 201, json: { pass: 'p'.repeat(22) } }));
  const say = (m: object): void => { room!.send(JSON.stringify(m)); };
  const show = (matches: TourMatchView[], full = false): void => { say({ t: 'bracket', seeds: [0, 1, 2, 3], matches: [...matches, ...Array.from({ length: 4 - matches.length }, () => none)], ...(matches[1]?.st === 'live' && { watch: [{ match: 1, id: 'cup-1', sim: SIM_VERSION, full }] }) }); };
  await page.routeWebSocket(/\/tournament$/, ws => {
    room = ws;
    ws.onMessage(raw => {
      if ((JSON.parse(String(raw)) as { t: string }).t !== 'join') return;
      say({ t: 'joined', you: 1, seat: 's'.repeat(22), token: TOKEN, code: 'ABCDEF', watch: 'w'.repeat(22) });
      say({ t: 'room', host: null, places: 4, rules: RULES, players: NAMES.map((name, i) => ({ id: i + 1, guest: true, on: true, look: look(name) })) });
      show([won, runs]);
    });
  });
  const got = await boot(page, { socket, search, hash: `#/t/${TOKEN}` });
  await shown(page, '#m-cup');
  return { ...got, show };
}
const watchButton = (page: Page) => page.locator('#m-cup [data-watch="1"]');

test('a player who waits watches from the bracket, and X and Other matches lead back to it @desktop @mobile', async ({ page }) => {
  const { errors, opened } = await bracket(page, ws => { ws.send(JSON.stringify({ t: 'end', reason: 'unavailable' })); });
  for (const way of ['#wv-back', '#wv-list']) {
    await expect(watchButton(page)).toHaveText('Ansehen');
    await watchButton(page).click(); await shown(page, '#m-watch-view');
    await expect(page.locator('#wv-end')).toBeVisible();
    await page.locator(way).dispatchEvent('click'); await shown(page, '#m-cup');
    await expect(page).toHaveURL(new RegExp(`#/t/${TOKEN}$`));
  }
  expect(opened).toEqual(['cup-1', 'cup-1']);
  // No match that is over stays in the history before the bracket.
  await page.click('#cup-back'); await shown(page, '#m-sub');
  expect(errors).toEqual([]);
});

test('the bracket calls a watching player back once the next opponent is known @desktop @mobile', async ({ page }) => {
  const { show } = await bracket(page);
  await watchButton(page).click(); await shown(page, '#m-watch-view');
  show([won, { ...won, winner: 2 }, none, { ...none, st: 'ready', left: 90_000 }]);
  await shown(page, '#m-cup');
  await expect(page.locator('#cup-foot [data-act="ready"]')).toBeEnabled();
  await expect(page.locator('#m-cup .cup-turn h3')).toHaveText(/Finale/);
  await expect(page).toHaveURL(new RegExp(`#/t/${TOKEN}$`));
  await expect(page.locator('#m-watch-view')).toBeHidden();
});

test('a match that still loads stays closed when the own match asks for Ready @desktop', async ({ page }) => {
  let release = (): void => {}, asked = false;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/watched-match-[^/]*\.js$/, async route => { asked = true; await held; await route.continue(); });
  // `wblazy`: nothing is fetched ahead, so the code loads only after the tap.
  const { show, opened } = await bracket(page, undefined, '?wblazy=1');
  expect(asked).toBe(false);
  await watchButton(page).click();
  await expect.poll(() => asked).toBe(true);
  show([{ ...none, st: 'ready', left: 90_000 }, runs]);
  await expect(page.locator('#cup-foot [data-act="ready"]')).toBeEnabled();
  await expect(page.locator('#m-cup [data-watch]')).toHaveCount(0);
  const loaded = page.waitForResponse(/watched-match-[^/]*\.js$/);
  release(); await loaded; await page.waitForTimeout(300);
  await shown(page, '#m-cup'); await expect(page.locator('#m-watch-view')).toBeHidden();
  expect(opened).toEqual([]);
});

test('a tournament match without a free place leads back to the bracket with a notice, and its button says Full @desktop', async ({ page }) => {
  const { show } = await bracket(page, ws => { ws.send(JSON.stringify({ t: 'error', code: 'full' })); });
  await watchButton(page).focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#toast .toast-item')).toContainText('alle Plätze');
  await shown(page, '#m-cup');
  show([won, runs], true);
  await expect(watchButton(page)).toBeDisabled(); await expect(watchButton(page)).toHaveText('Voll');
});

test('a point of the match keeps the focus on its Watch button @desktop', async ({ page }) => {
  const { show } = await bracket(page);
  await watchButton(page).focus();
  show([won, { ...runs, score: [5, 2] }]);
  await expect(page.locator('#m-cup .cup-live')).toHaveText(/5:2/);
  await expect(watchButton(page)).toBeFocused();
});
