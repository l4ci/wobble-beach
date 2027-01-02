import { clickTile } from '../support/play-panel';
import { expect, test, type Page } from '../support/test';
import { RUN_BONUSES, RUN_BONUS_IDS } from '../../src/config/run-bonuses';
import { BOT_FACTOR } from '../../src/data/economy';
import { KEYS } from '../../src/storage/keys';
import { installMenuPad } from '../support/menu-pad';
import { sessionJson, stubApi } from '../support/cloud-api';
import { collectPageErrors } from '../support/page-errors';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { PRESETS, twoKontoDocs } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';

// #2976: a run from its address: a match, the cards, the bonus in the next match, and the result after a loss.

/** A weekend doubles the gold; the tests that count it run on a weekday. */
const WEEKDAY = new Date('2026-11-18T12:00:00Z');
async function boot(page: Page, path = '/play/bonus-run', screen = '#m-bonus-run', build = 'dist', preset = PRESETS.player): Promise<void> {
  await seedPage(page, { preset }, ({ settings }) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), ...settings }));
  }, { settings: { turbo: true, setsMode: 5 } });
  await page.goto(`/${build}/en/index.html?wbdebug=1#${path}`);
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  await expect(page.locator(screen)).toBeVisible();
}
const state = (page: Page) => page.evaluate(() => { const s = window.__wbDebug!.session(), m = s.match; return { phase: m.phase, score: [...m.score], target: s.setsMode, games: Object.values(s.stats).map(x => x.games), records: s.stats[s.profile!.id]! }; });
const PAID = Math.round(5 * BOT_FACTOR[0]!) + Math.round(BOT_FACTOR[0]!);
const playing = (page: Page) => expect.poll(async () => (await state(page)).phase, { timeout: 15_000 }).toBe('play');
/** The next point decides: the ball drops on the side of the one who loses. */
async function finish(page: Page, winner: 'me' | 'rival'): Promise<void> {
  await playing(page);
  await page.evaluate(won => {
    const m = window.__wbDebug!.session().match;
    m.score = won ? [4, 1] : [1, 4];
    const drop = (): void => { if (m.phase !== 'play') return; Object.assign(m.ball, { x: won ? 780 : 20, y: 470, vx: 0, vy: 9 }); requestAnimationFrame(drop); };
    drop();
  }, winner === 'me');
}

test('@desktop @mobile a win leads to three cards, the taken bonus counts in the next match, a loss ends the run', async ({ page }) => {
  await page.clock.setFixedTime(WEEKDAY);
  const errors = collectPageErrors(page), card = page.locator('#m-bonus-run'), go = page.locator('#br-go');
  await boot(page);
  await expect(page.locator('.br-ladder canvas[data-ready]')).toHaveCount(10);
  expect(await page.locator('.br-ladder').evaluate(line => {   // in one step: the card may still move
    const l = line.getBoundingClientRect();
    return [...line.querySelectorAll('canvas')].filter(c => { const f = c.getBoundingClientRect(); return f.left < l.left || f.right > l.right || f.top < l.top - 1; }).length;
  }), 'figures outside the ladder').toBe(0);
  await go.click();
  await expect(page.locator('#run-strip')).toContainText('Match 1');
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 10_000 });
  await expect(page.locator('#gameover')).toBeHidden();
  await expect(page.locator('#run-strip')).toBeHidden();
  await expect(page.locator('.br-card')).toHaveCount(3);
  await go.click({ force: true });   // nothing chosen yet: the button (`aria-disabled`) only says what to do
  await expect(page.locator('.br-card')).toHaveCount(3);
  // The offer is random: Head Start gives points that are not paid, and the Second Chance would give the lost match back.
  const chosen = page.locator('.br-card:not([data-bonus="start"],[data-bonus="second"])').first(), name = await chosen.locator('strong').innerText();
  await chosen.click();
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  await go.dblclick();   // the second press of a double click does not start the match
  await expect(card).toHaveAttribute('data-view', 'due');
  await expect(go).toHaveText('Fight');
  await expect(card.locator('.br-look.big[data-ready]')).toHaveCount(1);
  expect((await state(page)).phase).toBe('menu');
  await go.click();
  await playing(page);
  await expect(page.locator('#run-strip')).toContainText('Match 2');
  await expect(page.locator('#run-strip .br-mark')).toHaveCount(1);
  await page.locator('#menubtn').click();
  await expect(page.locator('#p-run li')).toHaveCount(1);
  await expect(page.locator('#p-run')).toContainText('first to 5');
  await expect(page.locator('.pause-rules')).toBeHidden();   // it would name the points of an ordinary match
  expect((await page.locator('#p-run strong').innerText()).toLowerCase()).toBe(name.toLowerCase());
  await page.locator('#p-resume').click();
  await finish(page, 'rival');
  await expect(card).toHaveAttribute('data-view', 'result', { timeout: 10_000 });
  await expect(page.locator('.br-wins b')).toHaveText('1');
  await expect(page.locator('.br-best')).toHaveText('New best!');
  // #3099: the run is one match and, lost before its third win, one loss; its won match counts only for the run counter.
  const { records } = await state(page);
  expect([records.games, records.wins, records.losses, records.streak, records.secret.runwins]).toEqual([1, 0, 1, 0, 1]);
  // Both matches paid their own points: 5 in the win, 1 in the loss, against an Easy rival.
  expect(await page.evaluate(() => { const s = window.__wbDebug!.session(); return s.stats[s.profile!.id]!.gold; })).toBe(PAID);
  expect(errors).toEqual([]);
});

/** Opens the pause over the result and stays there until the result would have left by itself (`RUN_END_MS`). */
async function pauseResult(page: Page): Promise<void> {
  await expect.poll(async () => (await state(page)).phase, { timeout: 10_000, intervals: [50] }).toBe('over');
  await page.locator('#menubtn').click();
  await expect(page.locator('#p-resume')).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(page.locator('#p-resume')).toBeVisible();
}

test('@desktop @mobile the menu over a result and then Resume lead on in the run, after a win and after a loss (#3097)', async ({ page }) => {
  const errors = collectPageErrors(page), card = page.locator('#m-bonus-run'), go = page.locator('#br-go');
  await boot(page);
  await go.click();
  await finish(page, 'me');
  await pauseResult(page);
  await page.locator('#p-resume').click();
  await expect(card).toHaveAttribute('data-view', 'cards');
  await expect(page.locator('#run-strip')).toBeHidden();
  await page.locator('.br-card:not([data-bonus="second"])').first().click(); await go.click();
  await expect(go).toHaveText('Fight');
  await go.click();
  await playing(page);
  await expect(page.locator('#run-strip')).toContainText('Match 2');
  await finish(page, 'rival');
  await pauseResult(page);
  await page.locator('#p-resume').click();
  await expect(card).toHaveAttribute('data-view', 'result');
  await expect(page.locator('.br-wins b')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('@desktop the browser\'s Back out of the pause over a result keeps the win, and the next match starts (#3097)', async ({ page }) => {
  const errors = collectPageErrors(page), card = page.locator('#m-bonus-run'), go = page.locator('#br-go');
  await boot(page);
  await go.click();
  await finish(page, 'me');
  await pauseResult(page);
  await page.goBack();
  await expect(card).toHaveAttribute('data-view', 'cards');
  await page.locator('.br-card').first().click(); await go.click();
  await expect(go).toHaveText('Fight');
  await go.click();
  await playing(page);
  await expect(page.locator('#run-strip')).toContainText('Match 2');
  expect(errors).toEqual([]);
});

test('@desktop Back at the cards keeps the run, giving up ends it', async ({ page }) => {
  const card = page.locator('#m-bonus-run');
  await boot(page);
  await page.locator('#br-go').click();
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 10_000 });
  const names = await page.locator('.br-card strong').allInnerTexts();
  await page.locator('#br-back').click();
  await expect(page.locator('#m-sub')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/play/bonus-run'; });
  await expect(card).toBeVisible();
  expect(await page.locator('.br-card strong').allInnerTexts()).toEqual(names);
  await page.locator('.br-card').nth(1).click(); await page.locator('#br-go').click();
  await expect(page.locator('#br-go')).toHaveText('Fight');
  await page.locator('#br-go').click();
  await playing(page);
  await page.evaluate(() => { window.__wbDebug!.session().match.score = [2, 1]; });
  await page.locator('#menubtn').click(); await page.locator('#p-main').click();
  await page.locator('#p-sure button').filter({ hasText: /give up/i }).click();
  await expect(card).toHaveAttribute('data-view', 'result', { timeout: 10_000 });
});

test('@desktop a held Enter takes the card and stops at the next rival; a new press starts the match', async ({ page }) => {
  const card = page.locator('#m-bonus-run'), go = page.locator('#br-go');
  await boot(page);
  await go.click();
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 10_000 });
  await page.locator('.br-card').first().press('Enter');
  await go.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.down('Enter');   // the first is the press, the others are its repeats
  await expect(card).toHaveAttribute('data-view', 'due');
  await page.waitForTimeout(100);   // longer than the menu's delayed refocus
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(go).toBeFocused();
  expect((await state(page)).phase).toBe('menu');
  await page.keyboard.press('Enter');
  await playing(page);
  await expect(page.locator('#run-strip')).toContainText('Match 2');
});

test('@desktop a held pad button takes the card and stops at the next rival; a new press starts the match', async ({ page }) => {
  const card = page.locator('#m-bonus-run'), go = page.locator('#br-go'), pad = await installMenuPad(page);
  await boot(page);
  await go.click();
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 10_000 });
  await page.locator('.br-card').first().focus();
  await pad.tap(0);
  await go.focus();
  await pad.set([0]);
  await expect(card).toHaveAttribute('data-view', 'due');
  await page.waitForTimeout(600);   // longer than the repeat of a held direction
  expect((await state(page)).phase).toBe('menu');
  await pad.set([]);
  await expect(go).toBeFocused();
  await pad.tap(0);
  await playing(page);
  await expect(page.locator('#run-strip')).toContainText('Match 2');
});

test('@desktop the strip comes when its code arrives after the match', async ({ page }) => {
  await boot(page);
  await page.locator('#br-go').click();
  await playing(page);
  // The code of the screen arrives late on the next page.
  await page.route('**/assets/bonus-run-*.js', async route => {
    const response = await route.fetch(), body = await response.text();
    if (body.includes('br-ladder')) await new Promise(resolve => { setTimeout(resolve, 4_000); });
    await route.fulfill({ response, body });
  });
  await page.reload();
  await page.locator('#m-step1 [data-om-continue]').click();
  await expect.poll(async () => (await state(page)).phase, { timeout: 15_000 }).toBe('paused');
  // Another late screen opened meanwhile must not cost the strip.
  await page.locator('#p-stats').click();
  await expect(page.locator('#run-strip')).toContainText('Match 1', { timeout: 10_000 });
});

test('@desktop a match left and given up before its first point leaves nothing of the run on show', async ({ page }) => {
  await boot(page);
  await page.locator('#br-go').click();
  await playing(page);
  await page.goBack();
  await expect.poll(async () => (await state(page)).phase).toBe('paused');
  expect((await state(page)).score).toEqual([0, 0]);
  await page.getByRole('dialog', { name: /leave this match/i }).getByRole('button', { name: /^leave$/i }).click();
  await expect(page.locator('#m-bonus-run')).toHaveAttribute('data-view', 'due');
  await expect(page.locator('#br-go')).toHaveText('Continue');
  await page.locator('#br-back').click();
  await page.locator('#m-sub-back').click();   // the notice stands on the home screen only (#3084)
  await page.locator('#m-step1 [data-om-giveup]').click();
  await page.locator('#m-step1 [data-om-sure] button').filter({ hasText: /give up/i }).click();
  await expect(page.locator('#m-bonus-run')).toBeVisible();
  await expect(page.locator('#run-strip')).toBeHidden();
  await expect(page.locator('#p-run')).toHaveCount(0);
});

test('@desktop @mobile a reload keeps the three cards, and the match at its score', async ({ page }) => {
  const errors = collectPageErrors(page), card = page.locator('#m-bonus-run'), go = page.locator('#br-go'), names = page.locator('.br-card strong');
  const reload = async () => {
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  };
  await boot(page);
  await go.click();
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 10_000 });
  const offered = await names.allInnerTexts();
  await reload();
  await expect(card).toHaveAttribute('data-view', 'cards');
  expect(await names.allInnerTexts()).toEqual(offered);
  await page.locator('.br-card').first().click(); await go.click();
  // The next rival waits, also over a reload, with the bonus that was taken.
  await expect(go).toHaveText('Fight');
  const rival = await card.locator('.br-lead').innerText(), marks = await card.locator('.br-yours').innerHTML();
  await reload();
  await expect(card).toHaveAttribute('data-view', 'due');
  await expect(go).toHaveText('Fight');
  expect([await card.locator('.br-lead').innerText(), await card.locator('.br-yours').innerHTML()]).toEqual([rival, marks]);
  await go.click();
  await expect(page.locator('#run-strip')).toContainText('Match 2');
  // Nobody plays, so the rival scores: the match is left at a score that a fresh start does not have.
  await expect.poll(async () => (await state(page)).score[1], { timeout: 30_000 }).toBeGreaterThan(0);
  await page.goBack();
  await expect.poll(async () => (await state(page)).phase).toBe('paused');
  const { score } = await state(page);
  // The home screen offers the match; it goes on where it was, and giving it up there ends the run.
  await reload();
  await expect(page.locator('#m-step1 [data-om-title]')).toHaveText('Bonus Run · Match 2');
  await page.locator('#m-step1 [data-om-continue]').click();
  await expect.poll(async () => (await state(page)).phase).toBe('paused');
  expect((await state(page)).score).toEqual(score);
  await expect(page.locator('#run-strip')).toContainText('Match 2');
  await reload();
  await page.locator('#m-step1 [data-om-giveup]').click();
  await page.locator('#m-step1 [data-om-sure] button').filter({ hasText: /give up/i }).click();
  await expect(card).toHaveAttribute('data-view', 'result', { timeout: 10_000 });
  await expect(page.locator('.br-wins b')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('@desktop @mobile from the tile through a run: one card shows it at home, and its end shows the pay', async ({ page }) => {
  const errors = collectPageErrors(page), card = page.locator('#m-bonus-run'), notes = page.locator('.open-match:visible');
  await boot(page, '/play', '#m-sub');
  await expect(notes).toHaveCount(0);
  await clickTile(page, '#mode-run');
  await expect(card).toHaveAttribute('data-view', 'start');
  await page.locator('#br-go').click();
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 15_000 });
  await page.locator('#br-back').click();
  await expect(notes, 'the card stands on the home screen, under the panel').toHaveCount(0);
  // Between two matches the run closes no other mode.
  await expect(page.locator('.modebtn[data-mode="bot"]')).not.toHaveClass(/locked/);
  // After a reload the card is there before the code of the run.
  await page.reload();
  await page.locator('#m-sub-back').click();
  await expect(notes).toHaveCount(1);
  await expect(notes.locator('[data-om-title]')).toHaveText('Your Bonus Run: 1 win');
  await expect(notes.locator('[data-om-line]')).toHaveText('Next: choose a bonus, then match 2');
  await notes.locator('[data-om-continue]').click();
  await expect(card).toHaveAttribute('data-view', 'cards');
  await page.locator('#br-back').click();
  await page.locator('#m-sub-back').click();
  await notes.locator('[data-om-giveup]').click();
  await notes.locator('[data-om-cancel]').click();
  await expect(notes).toHaveCount(1);
  await notes.locator('[data-om-giveup]').click();
  await notes.locator('[data-om-yes]').click();
  await expect(card).toHaveAttribute('data-view', 'result');
  await expect(card.locator('.br-stop')).toHaveText('You ended the run.');
  const gold = await page.evaluate(() => { const s = window.__wbDebug!.session(); return s.stats[s.profile!.id]!.gold; });
  await expect(card.locator('.br-pay .gold')).toHaveText(`+${gold} gold`);
  await page.locator('#br-back').click();
  await expect(notes).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('@desktop @mobile when no bonus is left a gold card waits over a reload and is paid once, by the lost match and not by its repeat (#3093)', async ({ page }) => {
  await page.clock.setFixedTime(WEEKDAY);
  const errors = collectPageErrors(page), card = page.locator('#m-bonus-run'), go = page.locator('#br-go');
  const gold = () => page.evaluate(() => { const s = window.__wbDebug!.session(); return s.stats[s.profile!.id]!.gold; });
  await boot(page);
  await go.click();
  await finish(page, 'me');
  await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 10_000 });
  // The same run after 31 wins, with every bonus that goes together: the biggest body leaves net and ball at level 1.
  const picks = RUN_BONUS_IDS.flatMap(id => Array<string>(id === 'net' || id === 'ball' ? 1 : RUN_BONUSES[id].levels.length).fill(id));
  await page.evaluate(([key, all]) => {
    const doc = JSON.parse(localStorage.getItem(key)!);
    Object.assign(doc.runs[0], { wins: 31, picks: all, offer: [], lastOffer: [] });
    localStorage.setItem(key, JSON.stringify(doc));
  }, [KEYS.bonusRun, picks] as const);
  const reload = async () => { await page.reload(); await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true); };
  await reload();
  await expect(page.locator('.br-card strong')).toHaveText(['Gold', 'XP']);
  await page.locator('.br-card[data-bonus=gold]').click();
  await expect(go).toHaveText('Take: Gold');
  await go.click();
  await expect(card.locator('.br-from')).toHaveText('Your card pays with this match: +5 gold');
  await reload();
  await expect(card.locator('.br-from')).toContainText('+5 gold');
  const before = await gold();
  await go.click();
  await finish(page, 'rival');   // one point, given by Head Start: only the card pays
  await expect(go).toHaveText('Play again', { timeout: 10_000 });
  expect(await gold()).toBe(before + 5);
  await expect(card.locator('.br-from')).toHaveCount(0);
  await go.click();
  await finish(page, 'rival');
  await expect(card).toHaveAttribute('data-view', 'result', { timeout: 10_000 });
  await expect(card.locator('.br-from')).toHaveText('From cards: +5 gold');
  expect(await gold()).toBe(before + 5);
  expect(errors).toEqual([]);
});

// `known`: the page heard who plays before the connection went; else it was opened without one.
for (const known of [true, false]) test(`@desktop @mobile a run waits without a connection, can be left, and starts at the same match later (${known ? 'signed in' : 'opened without one'}, #3118)`, async ({ page }) => {
  let up = known;
  const steps: number[] = [], saves = linkedSaves(twoKontoDocs);
  await stubApi(page, { session: sessionJson({ accountId: 'acc1' }), rest: 503, answer: (route, path, request) => {
    if (!up) return route.abort('internetdisconnected');
    if (!path.startsWith('/api/account/matches/tickets')) return saves(route, path, request);
    if (path.endsWith('/start')) return route.fulfill({ json: { seed: 7 } });
    if (!path.endsWith('/tickets')) return route.fulfill({ json: {} });
    const req = request.postDataJSON() as { version: number; initialFrame: number; level: number; personality?: string[]; declared: object; rules: { run: { step: number } } };
    steps.push(req.rules.run.step);
    return route.fulfill({ status: 201, json: { id: `run-ticket-${steps.length}`, side: 0, mode: 'bot', initialFrame: req.initialFrame, version: req.version, expiresAt: Date.now() + 3_600_000, declared: req.declared,
      rules: { ...req.rules, level: req.level, ...(req.personality ? { personality: req.personality } : {}) } } });
  } });
  const synced = known ? page.waitForResponse('**/api/v4/account/saves') : null;
  await boot(page, '/play/bonus-run', '#m-bonus-run', 'dist-cloud', PRESETS.twoProfilesAccount);
  await synced;
  up = false;
  const card = page.locator('#m-bonus-run'), go = page.locator('#br-go'), toast = page.locator('#toast.show .toast-item');
  await go.click();
  await expect(toast).toContainText('You need a connection to go on. Your run waits at match 1.', { timeout: 10_000 });
  await expect(card).toHaveAttribute('data-view', 'due');
  await expect(go).toHaveText('Fight');
  expect((await state(page)).phase).toBe('menu');
  await page.click('#br-back');
  await expect(card).toBeHidden();
  await page.evaluate(() => { location.hash = '#/play/bonus-run'; });
  await expect(card).toHaveAttribute('data-view', 'due');
  up = true;
  const read = known ? null : page.waitForResponse('**/api/account');
  await page.evaluate(() => { dispatchEvent(new Event('online')); });
  await read;
  await go.click();
  await playing(page);
  await expect(page.locator('#run-strip')).toContainText('Match 1');
  expect(steps[0]).toBe(1);
});
