import { clickTile } from '../support/play-panel';
import { expect, test, type Page } from '../support/test';
import { installMenuPad } from '../support/menu-pad';
import { stubApi } from '../support/cloud-api';
import { collectPageErrors } from '../support/page-errors';
import { seedPage } from './boot-page';
import { NEWS, newestFirst } from '../../src/data/news';
import { settleHome } from './menu-entry';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';

// #2982, #3082: the playtest from the news to a match with crouch, spike and dive, on each device, and back to a match without them.

interface Seen { low: number; dive: boolean; spike: boolean; moves: boolean; phase: string }
const seen = (page: Page): Promise<Seen> => page.evaluate(() => {
  const s = window.__wbDebug!.session(), mv = s.match.blobs[0].mv;
  return { low: mv?.low ?? 0, dive: (mv?.diveT ?? 0) > 0 || (mv?.rec ?? 0) > 0, spike: (mv?.cool ?? 0) > 0, moves: !!mv, phase: s.match.phase };
});

const plays = (device: string) => ({ inputPreferences: { version: 1, choices: { 'profile:prof0001': [device] }, recovery: {}, deleted: [] } });

async function boot(page: Page, settings: Record<string, unknown> = {}, build = 'dist', once = false): Promise<void> {
  await seedPage(page, { preset: PRESETS.player, ...once && { once: { storage: 'session' as const, key: 'seeded' } } }, ({ settings }) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), ...settings }));
  }, { settings });
  await page.goto(`/${build}/en/index.html?wbdebug=1`);
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
}
/** Home, news, the entry above the post. */
async function openCard(page: Page): Promise<void> {
  await page.locator('#m-news-icon').click();
  await page.locator('#m-news-playtest').click();
}
async function startPlaytest(page: Page): Promise<void> {
  await openCard(page);
  await play(page);
}
/** From the entry on show to the running match. */
async function startPlaytestFrom(page: Page): Promise<void> {
  await page.locator('#m-news-playtest').click();
  await play(page);
}
async function play(page: Page): Promise<void> {
  await expect(page.locator('#m-playtest')).toBeVisible();
  await page.locator('#pt-bot').click();
  await expect.poll(async () => (await seen(page)).phase, { timeout: 15_000 }).toBe('play');
}
/** Leaves the running playtest through the pause; the card shows again. */
async function leave(page: Page): Promise<void> {
  await page.locator('#menubtn').click();
  await page.locator('#p-main').click();
  await expect(page.locator('#m-playtest')).toBeVisible();
}
/** Keeps the ball high over the bot's side, so no point ends while a control is tried. */
const holdBall = (page: Page) => page.evaluate(() => {
  const m = window.__wbDebug!.session().match;
  const keep = (): void => { if (m.phase === 'play') Object.assign(m.ball, { x: 700, y: 60, vx: 0, vy: 0 }); requestAnimationFrame(keep); };
  keep();
});

test('@desktop keyboard: S crouches, twice with a direction dives, and a second jump press spikes', async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page, plays('wasd')); await startPlaytest(page); await holdBall(page);
  await page.keyboard.down('KeyS');
  await expect.poll(async () => (await seen(page)).low).toBe(1);
  await page.keyboard.up('KeyS');
  await expect.poll(async () => (await seen(page)).low).toBe(0);

  await page.keyboard.down('KeyD');
  await page.keyboard.press('KeyS', { delay: 40 }); await page.keyboard.press('KeyS', { delay: 40 });
  await expect.poll(async () => (await seen(page)).dive).toBe(true);
  await page.keyboard.up('KeyD');
  await expect.poll(async () => (await seen(page)).dive).toBe(false);

  await page.keyboard.press('KeyW', { delay: 180 }); await page.keyboard.press('KeyW', { delay: 40 });
  await expect.poll(async () => (await seen(page)).spike).toBe(true);
  expect(errors).toEqual([]);
});

test('@desktop gamepad: B crouches and D-pad down does the same', async ({ page }) => {
  const pad = await installMenuPad(page);
  await boot(page, plays('gamepad')); await startPlaytest(page); await holdBall(page);
  for (const button of [1, 13]) {
    await pad.set([button]);
    await expect.poll(async () => (await seen(page)).low).toBe(1);
    await pad.set([]);
    await expect.poll(async () => (await seen(page)).low).toBe(0);
  }
});

test('@desktop a mouse player crouches with S or arrow down', async ({ page }) => {
  await boot(page, plays('mouse')); await startPlaytest(page); await holdBall(page);
  for (const key of ['KeyS', 'ArrowDown']) {
    await page.keyboard.down(key);
    await expect.poll(async () => (await seen(page)).low).toBe(1);
    await page.keyboard.up(key);
    await expect.poll(async () => (await seen(page)).low).toBe(0);
  }
});

test('@desktop a match against the bot after a playtest has no moves', async ({ page }) => {
  await boot(page); await startPlaytest(page);
  expect((await seen(page)).moves).toBe(true);
  await leave(page);
  await page.goto('/dist/en/index.html?wbdebug=1#/play');
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.locator('#m-play').click();
  await expect.poll(async () => (await seen(page)).phase, { timeout: 15_000 }).toBe('play');
  expect((await seen(page)).moves).toBe(false);
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(150);
  expect((await seen(page)).low).toBe(0);
});

test('@mobile the crouch button shows with the jump button and crouches while held', async ({ page }) => {
  await boot(page, { touchJump: 'button' }); await startPlaytest(page); await holdBall(page);
  const button = page.locator('#crouchbtn');
  await expect(button).toBeVisible();
  await button.dispatchEvent('pointerdown', { pointerId: 5, pointerType: 'touch', bubbles: true });
  await expect.poll(async () => (await seen(page)).low).toBe(1);
  await page.evaluate(() => dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, pointerType: 'touch' })));
  await expect.poll(async () => (await seen(page)).low).toBe(0);
});

/** Every post read and the news not opened since the playtest started. */
const UNREAD = { newsRead: NEWS.map(e => e.id) };
const headline = (page: Page) => page.locator('#m-news-headline');

// #3082: the entry in the news, by click and by touch.
test('@desktop @mobile the entry is unread until the news was opened, and Back returns to the post that opened the playtest, also after a match', async ({ page }) => {
  await boot(page, UNREAD);
  await expect(page.locator('#m-news-badge')).toBeVisible();
  await page.locator('#m-news-icon').click();
  await expect(page.locator('#m-news > :first-child')).toHaveId('m-news-playtest');
  await page.locator('#m-news-prev').click();
  await expect(page.locator('#m-news-next')).toBeEnabled();
  const post = await headline(page).textContent(), address = page.url();
  const onPost = async (): Promise<void> => { await expect(page.locator('#m-news')).toBeVisible(); await expect(headline(page)).toHaveText(post!); await expect(page).toHaveURL(address); };
  await page.locator('#m-news-playtest').click();
  await expect(page.locator('#m-playtest')).toBeVisible();
  await page.locator('#pt-back').click();
  await onPost();
  await startPlaytestFrom(page); await leave(page);
  await page.locator('#pt-back').click();
  await onPost();
  await page.locator('#m-news-back').click();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-news-badge')).toBeHidden();
});
const newestAddress = new RegExp(`#/news/${newestFirst(NEWS)[0].id}$`);
/** Closes the playtest that knows no post: the newest one opens, with the way into the playtest. */
async function backToNewest(page: Page): Promise<void> {
  await page.locator('#pt-back').click();
  await expect(page.locator('#m-news')).toBeVisible();
  await expect(page).toHaveURL(newestAddress);
  await expect(page.locator('#m-news-playtest')).toBeVisible();
}
test('@desktop without a known post Back opens the newest one: after a reload, a direct address, and an address typed at home', async ({ page }) => {
  await boot(page);
  await page.locator('#m-news-icon').click();
  await page.locator('#m-news-prev').click();
  await expect(page.locator('#m-news-next')).toBeEnabled();
  await page.locator('#m-news-playtest').click();
  await expect(page.locator('#m-playtest')).toBeVisible();
  await page.reload();
  await backToNewest(page);
  await page.locator('#m-news-back').click();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);

  // An older post opened the playtest before; the way home ends that trail.
  await page.locator('#m-news-icon').click();
  await page.locator('#m-news-prev').click();
  await expect(page.locator('#m-news-next')).toBeEnabled();
  await page.locator('#m-news-playtest').click();
  await page.locator('#pt-back').click();
  await expect(page).not.toHaveURL(newestAddress);
  await page.locator('#m-news-back').click();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.evaluate(() => { location.hash = '#/play/playtest'; });
  await expect(page.locator('#m-playtest')).toBeVisible();
  await backToNewest(page);
});
test('@desktop a cancelled online search returns to the playtest, and Back from there to the post', async ({ page }) => {
  await stubApi(page, { answer: (route, path) => path === '/api/playtest' ? route.fulfill({ json: { votes: true, online: true } }) : undefined });
  await boot(page, {}, 'dist-cloud');
  await page.locator('#m-news-icon').click();
  await page.locator('#m-news-prev').click();
  await expect(page.locator('#m-news-next')).toBeEnabled();
  const address = page.url();
  await page.locator('#m-news-playtest').click();
  await page.locator('#pt-quick').click();
  await expect(page.locator('#m-online-status')).toBeVisible();
  await page.locator('#os-back').click();
  await expect(page.locator('#m-playtest')).toBeVisible();
  await page.locator('#pt-back').click();
  await expect(page.locator('#m-news')).toBeVisible();
  await expect(page).toHaveURL(address);
});
/** The PLAY panel stands on the Playtest tab with this tile in yellow (#3084). */
async function onTab(page: Page, tile: string): Promise<void> {
  await expect(page.locator('#mg-playtest')).toBeVisible();
  await expect(page.locator('#play-tab-playtest')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#mg-playtest .modebtn.on')).toHaveId(tile);
}
const openTab = async (page: Page): Promise<void> => { await settleHome(page); await page.locator('#m-playbig').click(); await page.locator('#play-tab-playtest').click(); };
test('@desktop @mobile #3084: a search, a room and the card opened from the Playtest tab of the panel lead back to it', async ({ page }) => {
  await stubApi(page, { answer: (route, path) => path === '/api/playtest' ? route.fulfill({ json: { votes: true, online: true } }) : undefined });
  await boot(page, {}, 'dist-cloud');
  await openTab(page);
  for (const [tile, screen, back] of [['play-pt-quick', '#m-online-status', '#os-back'], ['play-pt-friend', '#m-online-status', '#os-back']] as const) {
    await page.locator(`#${tile}`).click();
    await expect(page.locator(screen)).toBeVisible();
    await page.locator(back).click();
    await onTab(page, tile);
    await expect(page).toHaveURL(/#\/play$/);
  }
  // The info card of the moves (#3330): the focus comes back to it, the yellow card stays the one played last.
  await page.locator('#play-pt-moves').click();
  await expect(page.locator('#m-playtest')).toBeVisible();
  await page.locator('#pt-back').click();
  await onTab(page, 'play-pt-friend');
  await expect(page.locator('#play-pt-moves')).toBeFocused();
});
test('@desktop @mobile #3084: a match from the Playtest tab has the moves and leads back to it, also after a reload', async ({ page }) => {
  await boot(page, {}, 'dist', true);   // the reload keeps the tile played last
  await openTab(page);
  await expect(page.locator('#play-pt-quick')).toBeHidden();   // no server here pairs playtest players
  await page.locator('#play-pt-bot').click();
  await expect.poll(async () => (await seen(page)).phase, { timeout: 15_000 }).toBe('play');
  expect((await seen(page)).moves).toBe(true);
  await leave(page);
  await page.locator('#pt-back').click();
  await onTab(page, 'play-pt-bot');
  await page.locator('#m-sub-back').click();
  await page.reload();
  await settleHome(page);
  await page.locator('#m-playbig').click();
  await onTab(page, 'play-pt-bot');
});
test('@desktop @mobile #3338: 2v2 from the Playtest tab has the moves and three bots, and leads back to the tab', async ({ page }) => {
  await boot(page);
  await openTab(page);
  await page.locator('#play-pt-2v2').click();
  await expect.poll(async () => (await seen(page)).phase, { timeout: 15_000 }).toBe('play');
  expect(await page.evaluate(() => { const s = window.__wbDebug!.session(); return [s.match.blobs.length, s.match.blobs.every(b => !!b.mv), s.matchVariant?.kind === 'team' && s.matchVariant.bots.filter(Boolean).length]; })).toEqual([4, true, 3]);
  await leave(page);
  await page.locator('#pt-back').click();
  await onTab(page, 'play-pt-2v2');
});
for (const input of ['keyboard', 'gamepad'] as const) test(`@desktop ${input}: the entry opens the playtest, and Back lands on it`, async ({ page }) => {
  const pad = input === 'gamepad' ? await installMenuPad(page) : null;
  await boot(page);
  const entry = page.locator('#m-news-playtest'), press = async (key: string, button: number) => { if (pad) await pad.tap(button); else await page.keyboard.press(key); };
  await settleHome(page);
  await page.locator('#m-news-icon').focus();
  await press('Enter', 0);
  await expect(page.locator('#m-news')).toBeVisible();
  for (let i = 0; i < 6 && !await entry.evaluate(e => e === document.activeElement); i++) await press('ArrowDown', 13);
  await expect(entry).toBeFocused();
  await press('Enter', 0);
  await expect(page.locator('#m-playtest')).toBeVisible();
  await press('Escape', 1);
  await expect(entry).toBeFocused();
});

/** One finger on the middle of the cross: down, the moves in px from there within one frame each, and it stays. */
const finger = (page: Page, moves: readonly (readonly [number, number])[]) => page.evaluate(async moves => {
  const box = document.getElementById('stick')!.getBoundingClientRect();
  const x = box.left + box.width / 2, y = box.top + box.height / 2, el = document.elementFromPoint(x, y)!;
  const send = (type: string, dx: number, dy: number): void => { el.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: x + dx, clientY: y + dy })); };
  send('pointerdown', 0, 0);
  for (const [dx, dy] of moves) { await new Promise(r => setTimeout(r, 12)); send('pointermove', dx, dy); }
}, moves);
const lift = (page: Page) => page.evaluate(() => { dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch', bubbles: true })); });

test('@mobile with the cross alone down crouches, a lower corner twice dives and up twice spikes; there is no crouch button', async ({ page }) => {
  await boot(page, { touchJump: 'stick' });
  await openCard(page);
  for (const [move, how] of [['crouch', 'Hold the down arrow'], ['spike', 'Press the up arrow twice'], ['dive', 'Tap a lower corner twice']]) {
    await expect(page.locator(`#pt-${move} [data-device="touch"]`)).toContainText(how!);
  }
  await page.locator('#pt-bot').click();
  await expect.poll(async () => (await seen(page)).phase, { timeout: 15_000 }).toBe('play');
  await holdBall(page);
  await expect(page.locator('#crouchbtn.show')).toHaveCount(0);
  await finger(page, [[0, 14], [1, 30], [2, 42]]);
  await expect(page.locator('#stick .crossart .d')).toBeVisible();
  await expect.poll(async () => (await seen(page)).low).toBe(1);
  expect((await seen(page)).dive).toBe(false);
  await lift(page);
  await expect.poll(async () => (await seen(page)).low).toBe(0);
  // Into the lower corner, back to the middle and into it again: down pressed twice, with a direction.
  await finger(page, [[44, 44], [0, 0], [44, 44]]);
  await expect.poll(async () => (await seen(page)).dive).toBe(true);
  await lift(page);
  await expect.poll(async () => (await seen(page)).dive).toBe(false);
  // Up, back to the middle, and up again while the wobble is in the air.
  await finger(page, [[0, -20], [0, -46], ...Array.from({ length: 14 }, () => [0, -46] as const), [0, 0], [0, 0], [0, -46]]);
  await expect.poll(async () => (await seen(page)).spike).toBe(true);
  await lift(page);
});

/** The server side of the votes: what it says about itself, and every vote it got. */
async function votesServer(page: Page, open = true): Promise<unknown[]> {
  const got: unknown[] = [];
  await stubApi(page, { answer: (route, path, request) => {
    if (path === '/api/playtest') return route.fulfill({ json: { votes: open } });
    if (path !== '/api/playtest/votes') return undefined;
    got.push(request.postDataJSON());
    return route.fulfill({ status: 204 });
  } });
  return got;
}
async function finishPlaytest(page: Page): Promise<void> {
  await page.locator('#pt-bot').click();
  await expect.poll(async () => (await seen(page)).phase, { timeout: 15_000 }).toBe('play');
  await page.evaluate(() => { const d = window.__wbDebug!, m = d.session().match; d.setScore([20, 0]); Object.assign(m.ball, { x: 700, y: 400, vx: 0, vy: 9 }); });
  await expect(page.locator('#gameover')).toBeVisible({ timeout: 15_000 });
  await page.locator('#go-exit').click();
  await expect(page.locator('#m-playtest')).toBeVisible();
}

test('@desktop the question comes after the first finished match, sends once and can be taken back', async ({ page }) => {
  const got = await votesServer(page);
  await boot(page, plays('wasd'), 'dist-cloud');
  await openCard(page);
  await expect(page.locator('#pt-rate')).toBeVisible();
  await finishPlaytest(page);
  await expect(page.locator('#playtest-question')).toBeVisible();
  await page.locator('.pq-thumb[data-move="dive"][data-vote="down"]').click();
  await page.locator('#pq-text').fill('Too slow');
  await page.locator('#pq-send').click();
  await expect(page.locator('.pq-thanks')).toBeVisible();
  expect(got).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), device: 'keyboard', mode: 'bot', votes: { dive: 'down' }, comment: 'Too slow' }]);
  await page.locator('#pq-ok').click();
  await page.locator('#pt-rate').click();
  await expect(page.locator('#pq-text')).toHaveValue('Too slow');
  await page.locator('.pq-thumb[data-move="dive"][data-vote="down"]').click();
  await page.locator('#pq-text').fill('');
  await page.locator('#pq-send').click();
  await expect(page.locator('.pq-thanks')).toBeVisible();
  expect(got[1]).toEqual({ ...(got[0] as object), votes: {}, comment: '' });
});

test('@desktop no question and no link while the server takes no votes', async ({ page }) => {
  const got = await votesServer(page, false);
  await boot(page, plays('wasd'), 'dist-cloud');
  await openCard(page);
  await expect(page.locator('#pt-bot')).toBeVisible();
  await expect(page.locator('#pt-rate')).toBeHidden();
  await finishPlaytest(page);
  await expect(page.locator('#playtest-question')).toBeHidden();
  expect(got).toEqual([]);
});

test('@desktop a player who voted can still delete the vote while the votes are switched off', async ({ page }) => {
  const got = await votesServer(page, false), id = '11111111-1111-4111-8111-111111111111';
  await page.addInitScript(kept => { if (!localStorage.getItem('bv.playtest.v1')) localStorage.setItem('bv.playtest.v1', kept); }, JSON.stringify({ id, votes: { dive: 'down' }, comment: '', played: 1, mode: 'bot' }));
  await boot(page, plays('wasd'), 'dist-cloud');
  await openCard(page);
  await page.locator('#pt-rate').click();
  await expect(page.locator('#pq-send')).toBeDisabled();
  await page.locator('.pq-thumb[data-move="dive"][data-vote="down"]').click();
  await page.locator('#pq-send').click();
  await expect(page.locator('.pq-thanks')).toBeVisible();
  expect(got).toEqual([{ id, device: 'keyboard', mode: 'bot', votes: {}, comment: '' }]);
  await page.locator('#pq-ok').click();
  await page.locator('#pt-back').click();
  await page.locator('#m-news-playtest').click();
  await expect(page.locator('#pt-rate')).toBeHidden();
});

test('@desktop after an error an emptied opinion can be sent at once', async ({ page }) => {
  const got: { votes: object }[] = [];
  await stubApi(page, { answer: (route, path, request) => {
    if (path === '/api/playtest') return route.fulfill({ json: { votes: true } });
    if (path !== '/api/playtest/votes') return undefined;
    got.push(request.postDataJSON() as { votes: object });
    return got.length === 1 ? route.abort() : route.fulfill({ status: 204 });
  } });
  await boot(page, plays('wasd'), 'dist-cloud');
  await openCard(page);
  await page.locator('#pt-rate').click();
  const thumb = page.locator('.pq-thumb[data-move="dive"][data-vote="down"]'), send = page.locator('#pq-send');
  await thumb.click(); await send.click();
  await expect(page.locator('.pq-error')).toBeVisible();
  await thumb.click();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.locator('.pq-thanks')).toBeVisible();
  expect(got.map(g => g.votes)).toEqual([{ dive: 'down' }, {}]);
});
