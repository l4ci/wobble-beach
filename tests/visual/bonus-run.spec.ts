import { expect, test, type Page } from '@playwright/test';
import { BOT_FACTOR } from '../../src/data/economy';
import { collectPageErrors } from '../support/page-errors';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';

// #2976: a run from its address: a match, the cards, the bonus in the next match, and the result after a loss.

async function boot(page: Page): Promise<void> {
  await seedPage(page, { preset: PRESETS.player }, ({ settings }) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), ...settings }));
  }, { settings: { turbo: true, setsMode: 5 } });
  await page.goto('/dist/en/index.html?wbdebug=1#/play/bonus-run');
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  await expect(page.locator('#m-bonus-run')).toBeVisible();
}
const state = (page: Page) => page.evaluate(() => { const s = window.__wbDebug!.session(), m = s.match; return { phase: m.phase, score: [...m.score], target: s.setsMode, games: Object.values(s.stats).map(x => x.games) }; });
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
  const chosen = page.locator('.br-card').first(), name = await chosen.locator('strong').innerText();
  await chosen.click();
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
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
  expect((await state(page)).games.every(n => !n)).toBe(true);
  // Both matches paid their own points: 5 in the win, 1 in the loss, against an Easy rival.
  expect(await page.evaluate(() => { const s = window.__wbDebug!.session(); return s.stats[s.profile!.id]!.gold; })).toBe(PAID);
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
  await playing(page);
  await page.evaluate(() => { window.__wbDebug!.session().match.score = [2, 1]; });
  await page.locator('#menubtn').click(); await page.locator('#p-main').click();
  await page.locator('#p-sure button').filter({ hasText: /give up/i }).click();
  await expect(card).toHaveAttribute('data-view', 'result', { timeout: 10_000 });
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
  await page.locator('#br-back').click();
  await page.locator('#m-sub [data-om-giveup]').click();
  await page.locator('#m-sub [data-om-sure] button').filter({ hasText: /give up/i }).click();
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
