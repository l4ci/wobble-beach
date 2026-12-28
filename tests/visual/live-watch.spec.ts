import { seedPage } from './boot-page';
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';
import { collectErrors } from './errors';
import { SIM_VERSION } from '../../src/sim/version';
import type { TourMatchView } from '@wobble/shared/protocol';

// #2895 in the built game: the list and the socket of the server are played by the test, everything else is the real wiring.
const look = (name: string) => ({ name, country: 'DE', color: 'Orange', ball: 'ball:logo', skin: { id: 'bumps', parts: [] } });
const match = (id: string) => ({ id, kind: 'quick', score: [0, 0], viewers: 1, full: false, looks: [look('Anna'), look('Ben')] });

/** Returns once the main menu has the answer of the list, so the play screen has its strip; with `late` the test answers itself. `list`: the matches or a status; `socket`: what the server does once a spectator names a match. */
async function boot(page: Page, options: { list?: () => Promise<object[] | number>; socket?: (ws: WebSocketRoute) => void; hash?: string; late?: boolean; search?: string } = {}) {
  const errors = collectErrors(page, m => /ERR_FAILED|WebSocket/.test(m.text())), opened: string[] = [];
  await page.route('**/watch/matches?sim=*', async route => {
    const got = await (options.list ?? (async () => [match('m1'), match('m2'), match('m3')]))();
    await route.fulfill(typeof got === 'number' ? { status: got, json: {} } : { json: { running: got.length, matches: got } });
  });
  await page.routeWebSocket(/\/watch$/, ws => { ws.onMessage(raw => { opened.push((JSON.parse(String(raw)) as { id: string }).id); options.socket?.(ws); }); });
  await seedPage(page, { preset: PRESETS.player });
  const answered = options.late ? null : page.waitForResponse('**/watch/matches?sim=*').then(r => r.finished());
  await page.goto(`/dist/de/index.html${options.search ?? ''}${options.hash ?? ''}`);
  await answered;
  await finishAnimations(page);
  return { errors, opened };
}
const shown = (page: Page, id: string) => expect(page.locator(id)).toHaveJSProperty('hidden', false);
const open = async (page: Page, id: string) => { await page.locator(`[data-live="${id}"] [data-live-open]`).click(); await shown(page, '#m-watch-view'); };

test('a match that ended before its data came shows the end panel @desktop @mobile', async ({ page }) => {
  const { errors } = await boot(page, { socket: ws => { ws.send(JSON.stringify({ t: 'error', code: 'not-found' })); } });
  await openPlay(page); await page.click('#live-strip'); await open(page, 'm1');
  await expect(page.locator('#wv-end-title')).toHaveText('Nicht mehr live');
  await expect(page.locator('#wv-status')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a connection that fails at once offers Retry, and says so again when it fails again @desktop', async ({ page }) => {
  const { opened } = await boot(page, { socket: ws => { void ws.close(); } });
  await openPlay(page); await page.click('#live-strip'); await open(page, 'm1');
  for (let tries = 1; tries <= 3; tries++) {
    await expect(page.locator('#wv-end-title')).toHaveText('Verbindung verloren');
    await expect.poll(() => opened.length).toBe(tries);
    if (tries < 3) await page.click('#wv-retry');
  }
});

test('one X leaves the list after any number of matches, and Back opens none that is over @desktop @mobile', async ({ page }) => {
  await boot(page, { socket: ws => { ws.send(JSON.stringify({ t: 'end', reason: 'unavailable' })); } });
  await openPlay(page); await page.click('#live-strip');
  for (const [id, way] of [['m1', '#wv-list'], ['m2', '#wv-back'], ['m3', '#wv-list']] as const) {
    await open(page, id); await expect(page.locator('#wv-end')).toBeVisible();
    // The panel covers the corner, so the X is pressed as Escape does it.
    await page.locator(way).dispatchEvent('click'); await shown(page, '#m-watch');
  }
  await expect(page).toHaveURL(/#\/watch$/);
  await page.click('#wl-back'); await shown(page, '#m-sub');
  await page.click('#live-strip'); await shown(page, '#m-watch');
  await open(page, 'm1'); await page.click('#wv-list'); await shown(page, '#m-watch');
  await page.goBack(); await shown(page, '#m-sub');
  await page.goForward(); await shown(page, '#m-watch');
  await page.goForward(); await shown(page, '#m-watch');
  await page.click('#wl-back'); await shown(page, '#m-sub');
});

test('a match without a free place leads back to the list with its notice, one X from the play screen @desktop', async ({ page }) => {
  await boot(page, { socket: ws => { ws.send(JSON.stringify({ t: 'error', code: 'full' })); } });
  await openPlay(page); await page.click('#live-strip');
  await page.locator('[data-live="m1"] [data-live-open]').click();
  await expect(page.locator('#wl-full')).toBeVisible();
  await page.click('#wl-back'); await shown(page, '#m-sub');
});

test('nothing on the play screen moves when the answer comes, whatever it is @desktop @mobile', async ({ page }) => {
  for (const answer of [[match('m1')], 404] as const) {
    let release = (): void => {};
    const late = new Promise<void>(resolve => { release = resolve; });
    await boot(page, { hash: '#/play', late: true, list: async () => { await late; return answer as object[] | number; } });
    await shown(page, '#m-sub');
    const places = () => page.locator('#m-sub :is(button,h2,h3):visible').evaluateAll(all => all.map(e => { const r = e.getBoundingClientRect(); return [e.id, Math.round(r.x), Math.round(r.y), Math.round(r.height)].join(); }));
    // The entrance of the screen is over once two looks agree.
    await expect(async () => { const now = await places(); await page.waitForTimeout(150); expect(await places()).toEqual(now); }).toPass();
    const before = await places(), answered = page.waitForResponse('**/watch/matches?sim=*');
    release(); await answered; await page.waitForTimeout(300);
    expect(await places(), String(answer)).toEqual(before);
    await page.unrouteAll();
  }
});

test('the play screen has the strip from the start once the main menu asked @desktop', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  await expect(page.locator('#live-strip small')).toHaveText('3 Matches laufen');
});

test('a match alone stands in the middle, and its score has room at the colon @desktop @mobile', async ({ page }) => {
  await boot(page, { list: async () => [match('m1')] });
  await openPlay(page); await page.click('#live-strip'); await shown(page, '#m-watch');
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
