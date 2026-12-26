import { seedPage } from './boot-page';
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';
import { collectErrors } from './errors';

// #2895 in the built game: the list and the socket of the server are played by the test, everything else is the real wiring.
const look = (name: string) => ({ name, country: 'DE', color: 'Orange', ball: 'ball:logo', skin: { id: 'bumps', parts: [] } });
const match = (id: string) => ({ id, kind: 'quick', score: [0, 0], viewers: 1, full: false, looks: [look('Anna'), look('Ben')] });

/** Returns once the main menu has the answer of the list, so the play screen has its strip; with `late` the test answers itself. `list`: the matches or a status; `socket`: what the server does once a spectator names a match. */
async function boot(page: Page, options: { list?: () => Promise<object[] | number>; socket?: (ws: WebSocketRoute) => void; hash?: string; late?: boolean } = {}) {
  const errors = collectErrors(page, m => /ERR_FAILED|WebSocket/.test(m.text())), opened: string[] = [];
  await page.route('**/watch/matches?sim=*', async route => {
    const got = await (options.list ?? (async () => [match('m1'), match('m2'), match('m3')]))();
    await route.fulfill(typeof got === 'number' ? { status: got, json: {} } : { json: { running: got.length, matches: got } });
  });
  await page.routeWebSocket(/\/watch$/, ws => { ws.onMessage(raw => { opened.push((JSON.parse(String(raw)) as { id: string }).id); options.socket?.(ws); }); });
  await seedPage(page, { preset: PRESETS.player });
  const answered = options.late ? null : page.waitForResponse('**/watch/matches?sim=*').then(r => r.finished());
  await page.goto(`/dist/de/index.html${options.hash ?? ''}`);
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
