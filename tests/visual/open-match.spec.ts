import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted, waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

/**
 * A started bot match survives a reload (#2407). Knowledge-base traps: wait for the booted menu after a reload, `expect.poll`
 * does not survive a reload, and the ticks run inside one `page.evaluate`.
 */
const SETTINGS = JSON.parse(PRESETS.player['bv.settings']!) as Record<string, unknown>;
const preset = (custom: Record<string, unknown> | null) => ({ ...PRESETS.player, 'bv.settings': JSON.stringify(custom ? { ...SETTINGS, custom: { ...(SETTINGS.custom as object), on: true, deuce: false, ...custom } } : SETTINGS) });

async function boot(page: Page, custom: Record<string, unknown> | null): Promise<void> {
  // `once`: the preset writes the settings once, so a reload keeps what the app saved.
  await seedPage(page, { preset: preset(custom), clock: 'deterministic', once: { storage: 'session', key: 'open-match-seeded' } });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, test.info().timeout);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
}
async function startBotMatch(page: Page): Promise<void> {
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
}
/** What a continued match must give back exactly: the state at the tick it was stored at. */
const summary = (page: Page) => page.evaluate(() => {
  const s = window.__wbDebug!.session(), m = s.match;
  return { phase: m.phase === 'paused' ? s.pausedFrom : m.phase, score: [...m.score], sets: [...m.sets], frame: m.frame, ball: [m.ball.x, m.ball.y, m.ball.vx, m.ball.vy],
    blobs: m.blobs.map(b => [b.x, b.y, b.vx, b.vy]), timer: m.timer };
});
const reload = async (page: Page): Promise<void> => {
  await page.reload();
  await expectBooted(page);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.evaluate(() => window.__tick(5));
};
/** A fresh load of the home address: after a finished match the old match address only leads to the setup screen. */
const home = async (page: Page): Promise<void> => {
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
};
const tickUntil = (page: Page, until: string, max = 60_000) => page.evaluate(([cond, limit]) => {
  const m = window.__wbDebug!.session().match, test = new Function('m', `return ${cond}`) as (m: unknown) => boolean;
  for (let i = 0; i < (limit as number) && !test(m); i++) window.__tick(1);
}, [until, max] as const);

test('a reload in the middle of a rally continues the same match from the pause screen @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  // Past the first point, in the middle of the next rally.
  await tickUntil(page, 'm.score[0] + m.score[1] >= 1 && m.phase === "play"');
  await page.evaluate(() => window.__tick(25));
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  const before = await summary(page);
  expect(before.phase).toBe('play');
  expect(before.score[0] + before.score[1]).toBeGreaterThanOrEqual(1);

  await reload(page);
  const notice = page.locator('#m-step1 [data-open-match]');
  await expect(notice).toBeVisible();
  await expect(notice.locator('[data-om-line]')).toContainText(`${before.score[0]}:${before.score[1]}`);
  // The open card names the limit (#2733, #2407 AC-13): the whole day is left, because the harness clock starts again at the reload.
  await expect(notice.locator('[data-om-time]')).toHaveText(/^Finish within 24 hours and (0 minutes|1 minute)$/);
  // Another bot start is closed with its reason.
  await expect(page.locator('#m-again')).toHaveAttribute('aria-disabled', 'true');
  expect(await page.evaluate(() => localStorage.getItem('bv.openMatch.v1'))).not.toBeNull();

  await notice.locator('[data-om-continue]').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  expect(await summary(page)).toEqual(before);
  expect(await page.evaluate(() => window.__wbDebug!.session().match.phase)).toBe('paused');

  // Resume as from any pause: the rally goes on from the stored tick, and the match ends with the score only rising.
  await page.locator('#p-resume').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.evaluate(() => window.__tick(130));   // 3, 2, 1 (#2966), then play
  const after = await summary(page);
  expect(after.frame).toBeGreaterThan(before.frame);
  expect(after.score[0]).toBeGreaterThanOrEqual(before.score[0]);
  expect(after.score[1]).toBeGreaterThanOrEqual(before.score[1]);
  await tickUntil(page, 'm.phase === "over"');
  const over = await summary(page);
  expect(over.phase).toBe('over');
  expect(Math.max(...over.score)).toBeGreaterThanOrEqual(4);
  expect(await page.evaluate(() => localStorage.getItem('bv.openMatch.v1'))).toBeNull();
  // The same finish does not come back after a reload: nothing is open, and a start is free again.
  await home(page);
  await expect(page.locator('#m-step1 [data-open-match]')).toBeHidden();
});

test('a reload during a set break keeps the sets and carries on into the next set @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 3, points: 5 });
  await startBotMatch(page);
  await tickUntil(page, 'm.phase === "setend"');
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  const before = await summary(page);
  expect(before.phase).toBe('setend');
  expect(before.sets[0] + before.sets[1]).toBe(1);

  await reload(page);
  await page.locator('#m-step1 [data-om-continue]').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  expect(await summary(page)).toEqual(before);
  await page.locator('#p-resume').click();
  await tickUntil(page, 'm.phase === "serve" || m.phase === "countdown" || m.phase === "play"');
  const next = await summary(page);
  expect(next.sets).toEqual(before.sets);
  // The next set starts from 0:0 and keeps the stored sets; the end of a match is proved by the first test.
  expect(next.score).toEqual([0, 0]);
});

test('closing the tab without a pause continues from the last point end @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  await tickUntil(page, 'm.score[0] + m.score[1] >= 2');
  const atPoint = await summary(page);
  await page.evaluate(() => window.__tick(15));
  await reload(page);
  await page.locator('#m-step1 [data-om-continue]').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  const back = await summary(page);
  // Not older than the last point end, never newer than the tick of the reload.
  expect(back.score[0] + back.score[1]).toBeGreaterThanOrEqual(atPoint.score[0] + atPoint.score[1]);
  expect(back.frame).toBeLessThanOrEqual(atPoint.frame + 15);
});

test('giving the match up from the notice ends it with its score and frees the starts @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  await tickUntil(page, 'm.score[0] + m.score[1] >= 1');
  await page.locator('#menubtn').click();
  await reload(page);
  const notice = page.locator('#m-step1 [data-open-match]');
  await notice.locator('[data-om-giveup]').click();
  await expect(notice.locator('[data-om-sure]')).toBeVisible();
  await notice.locator('[data-om-cancel]').click();
  await expect(notice.locator('[data-om-sure]')).toBeHidden();
  await notice.locator('[data-om-giveup]').click();
  await notice.locator('[data-om-yes]').click();
  await page.evaluate(() => window.__tick(5));
  await expect(page.locator('#gameover')).toBeVisible();
  expect(await page.evaluate(() => window.__wbDebug!.session().giveUp)).toEqual({ giver: 0 });
  expect(await page.evaluate(() => localStorage.getItem('bv.openMatch.v1'))).toBeNull();
  await home(page);
  await expect(page.locator('#m-step1 [data-open-match]')).toBeHidden();
  await expect(page.locator('#m-again')).toHaveAttribute('aria-disabled', 'false');
});

// #2734: Give up on the pause screen of a bot match asks once, like the notice.
async function pausedAfterAPoint(page: Page): Promise<void> {
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  await tickUntil(page, 'm.score[0] + m.score[1] >= 1');
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
}
const givenUp = (page: Page) => page.evaluate(() => window.__wbDebug!.session().giveUp);
async function expectCancelled(page: Page): Promise<void> {
  await expect(page.locator('#p-sure')).toBeHidden();
  await expect(page.locator('#m-pause')).toBeVisible();
  await expect(page.locator('#p-main')).toBeFocused();
  expect(await givenUp(page)).toBeNull();
}
async function expectGivenUp(page: Page): Promise<void> {
  await page.evaluate(() => window.__tick(5));
  await expect(page.locator('#gameover')).toBeVisible();
  expect(await givenUp(page)).toEqual({ giver: 0 });
  expect(await page.evaluate(() => localStorage.getItem('bv.openMatch.v1'))).toBeNull();
}

test('the pause asks before it gives a bot match up: keyboard @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await pausedAfterAPoint(page);
  const cancel = page.locator('#p-sure [data-om-cancel]'), yes = page.locator('#p-sure [data-om-yes]');
  for (const key of ['Escape', 'Enter']) {
    await page.locator('#p-main').focus();
    await page.keyboard.press('Enter');
    await expect(cancel).toBeFocused();
    await page.keyboard.press(key);
    await expectCancelled(page);
  }
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await expect(yes).toBeFocused();
  await page.keyboard.press('Enter');
  await expectGivenUp(page);
});

test('the pause asks before it gives a bot match up: touch @mobile', async ({ page }) => {
  test.setTimeout(120_000);
  await pausedAfterAPoint(page);
  await page.locator('#p-main').tap();
  await page.locator('#p-sure [data-om-cancel]').tap();
  await expectCancelled(page);
  await page.locator('#p-main').tap();
  await page.locator('#p-sure [data-om-yes]').tap();
  await expectGivenUp(page);
});

test('the pause asks before it gives a bot match up: gamepad @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const pad = { index: 0, id: 'pad', mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.assign(window, { menuPad: pad });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await pausedAfterAPoint(page);
  const tap = (button: number) => page.evaluate(b => {
    const key = (window as unknown as { menuPad: { buttons: { pressed: boolean; value: number }[] } }).menuPad.buttons[b];
    key.pressed = true; key.value = 1; window.__tick(2);
    key.pressed = false; key.value = 0; window.__tick(2);
  }, button);
  await page.evaluate(() => window.__tick(2));
  await page.locator('#p-main').focus();
  await tap(0);
  await expect(page.locator('#p-sure [data-om-cancel]')).toBeFocused();
  await tap(1);
  await expectCancelled(page);
  await tap(0);
  await tap(15);
  await expect(page.locator('#p-sure [data-om-yes]')).toBeFocused();
  await tap(0);
  await expectGivenUp(page);
});

test('a damaged stored match does not break the boot and is closed with a message @desktop', async ({ page }) => {
  await boot(page, null);
  await page.evaluate(() => localStorage.setItem('bv.openMatch.v1', '{"version":1,"entries":[{"profileId":"prof0001","replay":42}]}'));
  await reload(page);
  await expectBooted(page);
  await expect(page.locator('#m-step1 [data-open-match]')).toBeHidden();
  await expect(page.getByText('could not be continued')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('bv.openMatch.v1'))).toBeNull();
});

test('a full storage shows one notice on the pause screen and nothing over the court @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  const full = (on: boolean) => page.evaluate(blocked => {
    const w = window as unknown as { __setItem?: Storage['setItem'] };
    const write = w.__setItem ??= Storage.prototype.setItem;
    Storage.prototype.setItem = !blocked ? write : function (this: Storage, key: string, value: string) {
      if (key === 'bv.openMatch.v1') throw new DOMException('full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  }, on);
  const toast = page.locator('#toast .toast-item'), text = 'This match can no longer be continued after a reload (storage is full)';
  await full(true);
  // Two refused point-end writes, then a rally: the court stays clear.
  await tickUntil(page, 'm.score[0] + m.score[1] >= 2 && m.phase === "play"');
  await page.evaluate(() => window.__tick(25));
  await expect(page.locator('#toast')).toBeHidden();
  // The pause write is refused too; the three refusals leave one notice without a count.
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  await expect(toast).toHaveCount(1);
  await expect(toast).toBeVisible();
  await expect(toast.locator('.tt')).toHaveText(text);
  // Back in play it is gone, and after a write that worked the next pause has nothing to report.
  await page.locator('#p-resume').click();
  await expect(page.locator('#toast')).toBeHidden();
  await full(false);
  await page.evaluate(() => window.__tick(10));
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  await expect(toast).toHaveCount(0);
});

test('a hidden tab pauses a running bot match through the page\'s own listener and keeps it at that tick (#2736) @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  await tickUntil(page, 'm.phase === "play"');
  await page.evaluate(() => window.__tick(25));
  const stored = () => page.evaluate(() => localStorage.getItem('bv.openMatch.v1'));
  const atStart = await stored();
  // The real hook (`src/input/pointer.ts`): only the tab state is faked, the event goes to the page's own listener.
  const tab = (hidden: boolean) => page.evaluate(h => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  // Counter-check: a tab that turns visible pauses nothing.
  await tab(false);
  await page.evaluate(() => window.__tick(1));
  expect(await page.evaluate(() => window.__wbDebug!.session().match.phase)).toBe('play');
  await expect(page.locator('#m-pause')).toBeHidden();

  await tab(true);
  await expect(page.locator('#m-pause')).toBeVisible();
  const paused = await summary(page);
  expect(await page.evaluate(() => window.__wbDebug!.session().match.phase)).toBe('paused');
  expect(paused.phase).toBe('play');
  // The pause keeps the match at its tick: a reload continues exactly there.
  expect(await stored()).not.toBe(atStart);
  await tab(false);
  await reload(page);
  await page.locator('#m-step1 [data-open-match] [data-om-continue]').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  expect(await summary(page)).toEqual(paused);
});

test('an open bot match leaves the online and the tournament start free and closes the bot start (#2736) @desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page, { sets: 1, points: 5 });
  await startBotMatch(page);
  await tickUntil(page, 'm.phase === "play"');
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  await reload(page);
  await expect(page.locator('#m-step1 [data-open-match]')).toBeVisible();
  await openPlay(page);
  // Counter-check: the bot start is closed with its reason.
  await expect(page.locator('.modebtn[data-mode="bot"]')).toHaveAttribute('aria-disabled', 'true');
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  await expect(page.locator('#m-tour')).toBeVisible();
  await expect(page.locator('#toast')).toBeHidden();
  await home(page);
  await openPlay(page);
  await clickTile(page, '#oc-friend');   // the online lobby; Quick-Match needs a reachable server
  await expect(page.locator('#m-online')).toBeVisible();
  await expect(page.locator('#toast')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('bv.openMatch.v1'))).not.toBeNull();
});
