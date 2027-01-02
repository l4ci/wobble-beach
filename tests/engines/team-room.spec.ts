import { expect, type Page } from '@playwright/test';
import { leaveFirstMatch } from '../support/first-match';
import { clickTile } from '../support/play-panel';
import { appUrl, closeOpenedPages, openApp } from './online-player';
import { test } from './signaling';

test.afterEach(closeOpenedPages);

// #3000: a room for two against two between two browsers: each picks the own place, the host the level, and both play the same four wobbles.
const place = (page: Page, p: number) => page.locator(`#os-team [data-place="${p}"]`);
const state = (page: Page) => page.evaluate(() => {
  const s = window.__wbDebug!.session(), o = s.online;
  return { phase: window.__wbDebug!.online.phase, blobs: s.match.blobs.length, moves: s.match.blobs.some(b => b.mv), seats: o.rules.team?.online?.seats, level: o.rules.team?.online?.level, ticks: o.runner?.ticks ?? 0, end: o.endReason };
});
const xs = (page: Page) => page.evaluate(() => window.__wbDebug!.session().match.blobs.map(b => b.x));

/** From the home screen into a room, as a player does it. */
async function openRoom(page: Page): Promise<void> {
  await page.click('#m-playbig');
  // The first PLAY after onboarding starts a match at once (#2160): leave it and press PLAY again.
  if (await page.locator('#menu.hidden').count()) { await leaveFirstMatch(page); await page.click('#m-playbig'); }
  await clickTile(page, '#oc-team');
}

test('two people choose their places in a room and play with two bots', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3)]);
  await openRoom(a.page);
  await expect(a.page.locator('#os-code')).toHaveText(/^\w{4,}$/, { timeout: 20_000 });
  await expect(place(a.page, 0)).toHaveClass(/free/);
  await b.page.goto(`${appUrl()}&room=${await a.page.locator('#os-code').textContent()}`);
  await expect(place(b.page, 0)).toHaveClass(/me/, { timeout: 30_000 });
  await expect(place(a.page, 0)).toContainText('Ben');

  await place(b.page, 1).click();                      // the guest goes to the other side
  await expect(place(b.page, 1)).toHaveClass(/me/);
  await expect(place(a.page, 1)).toContainText('Ben');
  await place(a.page, 0).click();                      // the host goes back to the wall
  await expect(place(b.page, 0)).toContainText('Anna');
  await a.page.locator('#tr-level .strip-opt').nth(2).click();
  await expect(place(b.page, 2)).toContainText('Schwer');
  await expect(b.page.locator('#tr-level')).toBeHidden();
  await expect(b.page.locator('#os-start')).toBeHidden();

  await a.page.locator('#os-start').click();
  for (const { page } of [a, b]) await expect.poll(() => state(page), { timeout: 30_000 }).toMatchObject({ phase: 'playing', blobs: 4, moves: false, seats: [0, 1], level: 2 });
  await expect.poll(async () => (await state(b.page)).ticks, { timeout: 30_000 }).toBeGreaterThan(120);
  const before = await xs(a.page);
  await b.page.keyboard.down('KeyD'); await a.page.keyboard.down('KeyD');
  await expect.poll(async () => { const now = await xs(a.page); return [0, 1].map(p => Math.abs(now[p]! - before[p]!) > 15); }, { timeout: 15_000 }).toEqual([true, true]);
  expect((await state(b.page)).end).toBeNull();
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('the host sees that the other person left and opens the room again with the same places', async ({ browser }) => {
  test.setTimeout(120_000);
  const [a, b] = await Promise.all([openApp(browser, 'Anna', 0), openApp(browser, 'Ben', 3)]);
  await openRoom(a.page);
  await expect(a.page.locator('#os-code')).toHaveText(/^\w{4,}$/, { timeout: 20_000 });
  await b.page.goto(`${appUrl()}&room=${await a.page.locator('#os-code').textContent()}`);
  await expect(place(b.page, 0)).toHaveClass(/me/, { timeout: 30_000 });
  await place(a.page, 3).click();
  await expect(place(b.page, 3)).toContainText('Anna');
  await b.page.locator('#os-back').click();
  await expect(a.page.locator('#os-retry')).toBeVisible({ timeout: 30_000 });
  await expect(a.page.locator('#os-team')).toBeHidden();
  await a.page.locator('#os-retry').click();
  await expect(a.page.locator('#os-code')).toHaveText(/^\w{4,}$/, { timeout: 20_000 });
  await expect(place(a.page, 3)).toHaveClass(/me/);
});
