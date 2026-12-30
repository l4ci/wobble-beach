import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { PRESETS } from './presets';
import { stubApi } from '../support/cloud-api';

test.use({ locale: 'en-US', timezoneId: 'Europe/Berlin' });

const ID = 'prof0001';
const DAY = new Date('2026-12-14T10:00:00Z'), NEXT_DAY = new Date('2026-12-15T10:00:00Z');   // a Monday and its Tuesday

/** A guest tab on the home screen. `deaf`: the browser had put the tab to sleep, so it never hears of another tab's writes. */
async function openTab(context: BrowserContext, build: string, deaf = false, locks = true): Promise<Page> {
  const page = await context.newPage();
  if (build === 'dist-cloud') await stubApi(page);
  if (deaf) await page.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
  if (!locks) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { value: undefined }));
  await seedPage(page, { preset: PRESETS.playerPlayed, missing: 'bv.identities', clock: DAY });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${build}/index.html?wbdebug=1`);
  await settleHome(page);
  await idle(page);
  return page;
}
/** Every save that was asked for has reached the storage. */
const idle = (page: Page) => expect.poll(() => page.evaluate(async () => {
  if (!navigator.locks) return 0;
  const q = await navigator.locks.query();
  return [...q.held!, ...q.pending!].filter(l => l.name === 'wobble-beach-storage').length;
})).toBe(0);
type Stats = { games: number; wins: number; gold: number; xp: number; streak: number; quests: { daily: { key: string } } };
const stored = (page: Page) => page.evaluate(id => JSON.parse(localStorage.getItem(`bv.stats.${id}`)!) as Stats, ID);
const held = (page: Page) => page.evaluate(id => { const { games, gold, xp } = window.__wbDebug!.session().stats[id]!; return { games, gold, xp }; }, ID);
/** Wins `n` matches in this tab through the real settlement and waits for the saves. */
async function win(page: Page, n: number): Promise<void> {
  const before = (await stored(page)).games;
  await page.evaluate(n => {
    const api = window.__wbDebug!, S = api.session();
    for (let i = 0; i < n; i++) { S.matchIdentity++; S.mode = 'bot'; S.match.sets = [1, 0]; S.match.setScores = [[15, 9]]; api.recordProfileGame!(0, S.match.stats); }
  }, n);
  await expect.poll(async () => (await stored(page)).games).toBeGreaterThanOrEqual(before + n);
  await idle(page);
}
const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });

for (const build of ['dist', 'dist-cloud']) {
  test(`a result in an old guest tab is added to what another tab saved (${build}) @desktop`, async ({ context }) => {
    const old = await openTab(context, build, true), other = await openTab(context, build);
    const start = await stored(other);
    await win(other, 3);
    const played = await stored(other);
    expect(played.games).toBe(start.games + 3);
    expect(played.gold).toBeGreaterThan(start.gold);
    await win(old, 1);
    const end = await stored(old);
    expect({ games: end.games, wins: end.wins }).toEqual({ games: start.games + 4, wins: start.wins + 4 });
    expect(end.gold).toBeGreaterThan(played.gold);
    expect(end.xp).toBeGreaterThan(played.xp);
    expect(await held(old)).toEqual({ games: end.games, gold: end.gold, xp: end.xp });   // the old tab shows the saved values
    await win(old, 1);
    expect((await stored(old)).games).toBe(start.games + 5);   // nothing counts twice
  });

  test(`a guest tab that comes back the next day renews only its quests (${build}) @desktop`, async ({ context }) => {
    const old = await openTab(context, build, true), other = await openTab(context, build);
    await win(other, 3);
    const played = await stored(other);
    expect(played.quests.daily.key).toBe('2026-12-14');
    await old.clock.setFixedTime(NEXT_DAY);
    await comeBack(old);
    await expect.poll(async () => (await stored(old)).quests.daily.key).toBe('2026-12-15');
    await idle(old);
    const { quests: _new, ...now } = await stored(old), { quests: _old, ...before } = played;
    expect(now).toEqual(before);
  });
}

test('an open guest tab shows what another tab saved @desktop', async ({ context }) => {
  const old = await openTab(context, 'dist'), other = await openTab(context, 'dist');
  await win(other, 3);
  const { games, gold, xp } = await stored(other);
  await expect.poll(() => held(old)).toEqual({ games, gold, xp });
});

test('two guest tabs add up in a browser without Web Locks @desktop', async ({ context }) => {
  const old = await openTab(context, 'dist-cloud', true, false), other = await openTab(context, 'dist-cloud', false, false);
  const start = await stored(other);
  await win(other, 3);
  await win(old, 1);
  expect((await stored(old)).games).toBe(start.games + 4);
});
