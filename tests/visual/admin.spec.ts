import { clickTile } from '../support/play-panel';
import { MOVES_STANDARD } from '../../src/config/moves';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { accountJson } from './panel-boot';
import { pickLang } from './settings-lang';
import type { AdminStats } from '../../packages/shared';
import { expectBooted } from './wait-for-state';
import { CONNECT_FAILURE_REASONS } from '../../packages/shared/src/protocol/connect-failure';
import { stubApi } from '../support/cloud-api';
import { collectPageErrors } from '../support/page-errors';
import { installMenuPad } from '../support/menu-pad';
import { replayFixture } from '../support/replay-fixture';

// Chromium and WebKit, desktop and mobile: translated aggregate states and scroll/overflow behavior.
// Tests that check only state and access (no layout, no touch) carry @desktop alone: Chromium and WebKit, no mobile projects (#2768).
const stats: AdminStats = {
  asOf: '2026-11-03T00:00:00.000Z',
  bots: { window: 'utc-days', minMatches: 10, days: [
    { day: '2026-11-02', personality: 'classic', level: 0, matches: 12, playerWins: 9 },
    { day: '2026-11-03', personality: 'classic', level: 2, matches: 10, playerWins: 2 },
    { day: '2026-11-02', personality: 'wall', level: 1, matches: 1, playerWins: 1 },
    { day: '2026-10-10', personality: 'classic', level: 0, matches: 20, playerWins: 5 },
  ] },
  tracking: {
    coverage: 'recorded', live: { windowSeconds: 60, visitors: 4, matches: { total: 3, solo: 1, '2p': 0, bots: 0, tournament: 1, online: 1 } },
    periods: ([7, 30] as const).map(days => ({ days, from: days === 7 ? '2026-10-27T00:00:00.000Z' : '2026-10-04T00:00:00.000Z', to: '2026-11-03T00:00:00.000Z', visits: days === 7 ? 1234 : 4321, directVisits: 20,
      referrers: [{ host: 'search.example', visits: 50 }, { host: ['x'.repeat(63), 'x'.repeat(63), 'x'.repeat(63), 'x'.repeat(61)].join('.'), visits: 1 }],
      matches: { solo: 30, '2p': 2, bots: 1, tournament: 10, online: 6 }, registrations: 3 })),
  },
  accounts: { total: 12345, new7Days: 2, new30Days: 20, unknownCreatedAt: 1 },
  devices: { guests: 54321, new7Days: 3, new30Days: 30 },
  storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 },
  rooms: { current: 3, scope: 'instance', since: '2026-11-02T12:00:00.000Z', coverage: 'incomplete', days: Array.from({ length: 30 }, (_, index) => ({ day: new Date(Date.UTC(2026, 9, 5 + index)).toISOString().slice(0, 10), code: index < 28 ? null : index, quick: index < 28 ? null : 0, coverage: index < 28 ? 'uninstrumented' : 'incomplete' })) },
};
const reportId = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const reportReplay = replayFixture(600, { mode: 'online' }).doc;
type Lang = 'de' | 'en' | 'da' | 'es' | 'fr' | 'it' | 'pl' | 'tr';
async function setup(page: Page, lang: Lang, initialAdmin: boolean | null = true, publishedNames = false, address = '') {
  let admin = initialAdmin, statsStatus = 200, trackingUnavailable = false;
  let botStats = stats.bots;
  const sets: { set: number; numbers: typeof MOVES_STANDARD }[] = [{ set: 1, numbers: MOVES_STANDARD }];
  const hits: string[] = [], errors = collectPageErrors(page);
  await seedPage(page, { preset: PRESETS.player, clear: true }, ({ lang }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!); settings.lang = lang; localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { lang });
  await stubApi(page, { session: () => admin === null ? null : accountJson(admin), rest: 200, answer: (route, path) => {
    hits.push(path);
    if (path === '/api/admin/playtest') {
      const q = new URL(route.request().url()).searchParams, touch = q.get('controls') === 'touch';
      hits.push(`playtest?${q}`);
      return route.fulfill({ status: statsStatus, json: { asOf: stats.asOf, votesOn: true, players: touch ? 1 : 3, matches: { bot: 7, online: 2 },
        moves: { crouch: { up: touch ? 1 : 3, down: touch ? 0 : 1 }, spike: { up: 0, down: 0 }, dive: { up: 0, down: 1 } },
        comments: [{ day: '2026-11-02', device: 'touch', mode: 'bot', votes: { crouch: 'up' }, comment: q.has('cursor') ? 'Second page' : `<b>x</b> https://example.com ${'w'.repeat(200)}` }], nextCursor: q.has('cursor') ? null : '1793577600000-1' } });
    }
    if (path === '/api/admin/feedback/ratings') return route.fulfill({ status: statsStatus, json: { asOf: stats.asOf, on: true, counts: [0, 1, 0, 2, 5], weeks: [{ week: '2026-10-26', count: 8, sum: 35 }] } });
    if (path === '/api/admin/feedback/messages') {
      const q = new URL(route.request().url()).searchParams, kind = q.get('kind')!, bug = kind === 'bug';
      hits.push(`feedback?${q}`);
      const messages = Array.from({ length: q.has('cursor') ? 1 : 12 }, (_, i) => ({ id: reportId(i), at: stats.asOf, text: q.has('cursor') ? 'Second page' : `<img src=x onerror=alert(1)> ${i}`, sender: i ? { accountId: reportId(90), name: 'Sunny' } : null, rating: bug ? null : 4,
        ...(bug ? { replay: 'kept', tech: { version: '0.38.0', browser: 'Chrome 143', device: 'phone', screen: '393x852', lang: 'en', from: 'm-settings' } } : {}) }));
      return route.fulfill({ status: statsStatus, json: { asOf: stats.asOf, kind, messages, nextCursor: bug || q.has('cursor') ? null : `1793577600000_${reportId(11)}` } });
    }
    if (path.startsWith('/api/admin/feedback/replays/')) {
      if (path.endsWith(reportId(10))) return route.fulfill({ status: 404, json: { error: 'not-found' } });
      return route.fulfill({ json: path.endsWith(reportId(9)) ? { ...reportReplay, finalChecksum: 1 } : reportReplay });
    }
    if (path === '/api/admin/playtest/numbers') {
      const write = route.request().method() === 'PUT' ? route.request().postDataJSON() as { numbers: typeof MOVES_STANDARD; from: number } : null;
      if (write) {
        hits.push(`save ${write.from}`);
        if (statsStatus !== 200) return route.fulfill({ status: statsStatus, json: {} });
        if (write.from !== sets[0]!.set) return route.fulfill({ status: 409, json: { error: 'numbers-changed' } });
        sets.unshift({ set: sets.length + 1, numbers: write.numbers });
      }
      return route.fulfill({ status: statsStatus, json: { asOf: stats.asOf, active: { no: sets[0]!.set, numbers: sets[0]!.numbers },
        log: sets.slice(0, -1).map(s => ({ ...s, at: stats.asOf, accountId: null, name: s.set === 2 ? 'Mika <b>' : null })),
        sets: sets.map(s => ({ set: s.set, players: 1, moves: { crouch: { up: 1, down: 0 }, spike: { up: 0, down: 0 }, dive: { up: 0, down: 0 } }, matches: { bot: 2, online: 1 } })) } });
    }
    if (path === '/api/account/logout') { admin = null; return route.fulfill({ status: 204 }); }
    if (path === '/api/profiles/AAAAAAAAAAAAAAAAAAAAAA') {
      return route.fulfill({ json: { name: 'Ada <Beach>', country: 'DE', level: 1, rating: null, provisional: false, rank: null, look: null, stats: { matches: 0, wins: 0, bestStreak: 0, onlineWins: 0, smashes: 0, seconds: 0 } } });
    }
    if (path === '/api/admin/accounts') {
      const accounts = [
        { accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: stats.asOf, ...(publishedNames ? { name: 'Ada <Beach>', publicId: 'AAAAAAAAAAAAAAAAAAAAAA', hidden: false } : {}) },
        { accountId: '00000000-0000-4000-8000-000000000002', lastOnlineAt: null, ...(publishedNames ? { name: 'Hidden Bea', publicId: 'BBBBBBBBBBBBBBBBBBBBBB', hidden: true } : {}) },
        ...(publishedNames ? [{ accountId: '00000000-0000-4000-8000-000000000003', lastOnlineAt: null }] : []),
      ];
      return route.fulfill({ status: statsStatus, json: statsStatus === 200 ? { asOf: stats.asOf, accounts, nextCursor: new URL(route.request().url()).searchParams.has('cursor') ? null : 'next-page' } : {} });
    }
    if (path === '/api/admin/connections') return route.fulfill({ status: statsStatus, json: { asOf: '2026-12-28T10:00:00.000Z', relay: { active: 'own', cloudflare: 'used-up', ownSingles: 4, since: '2026-12-27T08:30:00.000Z' },
      month: { bytes: 350_000_000_000, limit: 350_000_000_000, resets: '2027-01-01' }, outcomes: { days: 30, opened: 24, relayed: 6, minOpened: 100, failures: CONNECT_FAILURE_REASONS.map((reason, i) => ({ reason, count: 14 - i })) } } });
    if (path === '/api/admin/stats') return route.fulfill({ status: statsStatus, json: statsStatus === 200 ? { ...stats, bots: botStats, ...(trackingUnavailable ? { tracking: { coverage: 'unavailable' } } : {}) } : {} });
    return undefined;
  } });
  await page.goto(`/dist-cloud/index.html${address}`);
  await expectBooted(page);
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  return { errors, hits, sets, revoke() { admin = false; statsStatus = 403; }, fail() { statsStatus = 500; }, recover() { statsStatus = 200; trackingUnavailable = false; }, unavailable() { trackingUnavailable = true; }, bots(value: AdminStats['bots']) { botStats = value; } };
}
/** The admin entry lives in Settings since the Lobby home (#1126). */
async function openAdmin(page: Page) { await page.click('#settings-button'); await page.click('#settings-admin'); }
async function openSettings(page: Page) { await page.click('#settings-button'); await expect(page.locator('#m-settings')).toBeVisible(); }
async function insideViewport(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox(), viewport = page.viewportSize()!;
  expect(box).not.toBeNull(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width); expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
}
for (const lang of ['de', 'en'] as const) {
  test(`224 admin ${lang} aggregates and small-screen navigation @desktop @mobile`, async ({ page }, info) => {
    if (info.project.name === 'mobile') await page.setViewportSize({ width: 390, height: 500 });
    const state = await setup(page, lang);
    await openSettings(page);
    await expect(page.locator('#r-admin')).toBeVisible();
    await page.locator('#settings-admin').focus(); await page.keyboard.press('Enter');
    await expect(page.locator('#m-admin')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#admin-tabs [role=tab]')).toHaveCount(7);
    await expect(page.locator('#admin-tab-home')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.admin-home .admin-tile')).toHaveCount(1);
    expect(state.hits).not.toContain('/api/admin/accounts');
    await page.locator('#admin-tab-accounts').click();
    await expect(page.locator('#admin-figures')).toContainText(lang === 'de' ? 'Historische Konten' : 'Historical accounts');
    await page.locator('#admin-tab-system').click();
    await expect(page.locator('#admin-figures')).toContainText(lang === 'de' ? 'Untergrenzen' : 'lower bounds');
    // Rooms per day open as a chart (#1633); the switch shows the table with one row per day.
    await expect(page.locator('#admin-chart-rooms path.chart-line')).toHaveCount(2);
    await page.locator('#admin-rooms-switch').click();
    await expect(page.locator('#admin-chart-rooms')).toHaveCount(0);
    await expect(page.locator('#admin-figures tbody tr')).toHaveCount(30);
    await expect(page.locator('#admin-asof')).toContainText(lang === 'de' ? 'Datenstand' : 'As of');
    await expect(page.locator('#admin-refresh')).toBeEnabled();
    await page.locator('#admin-tab-statistics').click();
    await expect(page.locator('[data-live-visitors]')).toHaveText('4');
    await expect(page.locator('[data-live-matches]')).toHaveText('3');
    await expect(page.locator('[data-period]')).toHaveCount(1);
    await expect(page.locator('[data-period="7"] > h4:first-child')).toHaveText(lang === 'de' ? 'Letzte 7 Tage' : 'Last 7 days');
    await page.locator('#admin-period-30').click();
    await expect(page.locator('[data-period="30"] > h4:first-child')).toHaveText(lang === 'de' ? 'Letzte 30 Tage' : 'Last 30 days');
    await expect(page.locator('#admin-tracking')).toContainText('search.example');
    await expect(page.locator('#admin-tracking .admin-chart')).toHaveCount(5);
    await expect(page.locator('#admin-tracking')).toContainText(lang === 'de' ? '60 Sekunden' : '60 seconds');
    await expect(page.locator('#admin-tracking')).toContainText(lang === 'de' ? 'Untergrenzen' : 'lower bounds');
    await page.locator('#admin-refresh').click();
    await expect(page.locator('#admin-tab-statistics')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-period="30"]')).toBeVisible();
    await page.locator('#admin-tab-statistics').focus();
    await page.keyboard.press('End');
    await expect(page.locator('#admin-tab-system')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.locator('#admin-tab-home')).toBeFocused();
    await page.locator('#admin-go-statistics').click();
    await expect(page.locator('[data-period="30"]')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`admin-tracking-${lang}.png`) });
    await page.locator('#cardwrap > .cv:not([hidden])').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await insideViewport(page, '#admin-back'); await insideViewport(page, '#m-title');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`admin-${lang}.png`) });
    await page.keyboard.press('Escape'); await expect(page.locator('#m-settings')).toBeVisible();   // Back returns to Settings, where the entry lives
    await page.click('#m-settings-back'); await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(state.errors).toEqual([]);
  });
}
test('224 denied entry, error retry, and revoked role clear the open screen @desktop', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page); await page.locator('#admin-tab-accounts').click(); await expect(page.locator('#admin-figures')).toContainText('Registered accounts');
  state.fail(); await page.click('#admin-refresh'); await expect(page.locator('#admin-status')).toContainText('could not be loaded');
  await expect(page.locator('#admin-figures')).toBeEmpty(); await expect(page.locator('#admin-refresh')).toBeEnabled();
  state.recover(); await page.click('#admin-refresh'); await expect(page.locator('#admin-figures')).toContainText('Registered accounts');
  state.revoke(); await page.click('#admin-refresh'); await expect(page.locator('#admin-status')).toContainText('signed-in admins only');
  await expect(page.locator('#admin-figures')).toBeEmpty(); await expect(page.locator('#admin-asof')).toBeEmpty();
  await expect(page.locator('#admin-refresh')).toBeDisabled();
  // The entry is gone from Settings once the role is lost.
  await page.click('#admin-back'); await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#r-admin')).toHaveJSProperty('hidden', true);
  expect(state.errors).toEqual([]);
});
// Separate pages keep one role's pending device requests and page errors out of the next role's navigation.
for (const role of [null, false] as const) {
  test(`224 ${role === null ? 'guest' : 'regular account'} cannot reveal aggregates through DOM manipulation @desktop`, async ({ page }) => {
    const state = await setup(page, 'en', role);
    await openSettings(page);
    await expect(page.locator('#r-admin')).toHaveJSProperty('hidden', true);
    await page.evaluate(() => { document.getElementById('r-admin')!.hidden = false; document.getElementById('settings-admin')!.click(); });
    // The admin screen mounts only when an admin opens it (#2163): a revealed entry leaves no admin markup to unhide or refresh.
    await expect(page.locator('#m-settings')).toBeVisible();
    await expect(page.locator('#m-admin, #admin-figures, #admin-refresh')).toHaveCount(0);
    expect(state.hits).not.toContain('/api/admin/stats'); expect(state.errors).toEqual([]);
  });
}
test('224 loading response cannot restore aggregates after logout @desktop', async ({ page }) => {
  const state = await setup(page, 'en');
  let release!: () => void, entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/admin/stats', async route => { entered(); await released; await route.fulfill({ status: 200, json: stats }); });
  await openAdmin(page); await started;
  await expect(page.locator('#admin-status')).toContainText('Loading'); await expect(page.locator('#admin-refresh')).toBeDisabled();
  await page.click('#admin-back'); await page.click('#m-settings-back'); await page.click('#m-profile1'); await page.click('#pm-account');
  await expect(page.locator('#account-logout')).toBeEnabled(); await page.click('#account-logout');
  await expect(page.locator('#account-logout')).toHaveJSProperty('hidden', true);
  const response = page.waitForResponse('**/api/admin/stats'); release(); await response;
  await page.click('#ac-back'); await openSettings(page); await expect(page.locator('#r-admin')).toHaveJSProperty('hidden', true);   // the entry stays hidden after logout
  await page.evaluate(() => { document.getElementById('m-admin')!.hidden = false; });
  await expect(page.locator('#admin-figures')).toBeEmpty(); await expect(page.locator('#admin-asof')).toBeEmpty();
  expect(state.errors).toEqual([]);
});

test('949 tracking unavailable remains distinct from zero and refresh recovers @desktop', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  await expect(page.locator('[data-live-visitors]')).toHaveText('4');
  expect(state.hits.filter(path => path === '/api/admin/stats')).toHaveLength(1);
  state.unavailable(); await page.locator('#admin-refresh').click();
  await expect(page.locator('.admin-home')).toContainText('Unavailable');
  await page.locator('#admin-go-statistics').click();
  await expect(page.locator('#admin-tracking')).toContainText('Unavailable');
  await expect(page.locator('#admin-tracking [data-live-visitors]')).toHaveCount(0);
  await page.locator('#admin-tab-accounts').click();
  await expect(page.locator('#admin-figures')).toContainText('Registered accounts');
  expect(state.hits.filter(path => path === '/api/admin/stats')).toHaveLength(2);
  state.recover(); await page.locator('#admin-refresh').click();
  await page.locator('#admin-tab-statistics').click();
  await expect(page.locator('[data-live-visitors]')).toHaveText('4');
  expect(state.errors).toEqual([]);
});


test('995 account UUIDs, unknown timestamp, paging, refresh and role loss @desktop @mobile', async ({ page }, info) => {
  if (info.project.name === 'mobile') await page.setViewportSize({ width: 390, height: 500 });
  const state = await setup(page, 'en');
  await openAdmin(page);
  await page.locator('#admin-tab-accounts').click();
  await expect(page.locator('[data-account-row]')).toHaveCount(2);
  await expect(page.locator('#admin-account-list')).toContainText('00000000-0000-4000-8000-000000000001');
  await expect(page.locator('#admin-account-list')).toContainText('Unknown');
  await expect(page.locator('#admin-account-list')).not.toContainText('@');
  await page.locator('#admin-accounts-next').click();
  await expect(page.locator('#admin-accounts-next')).toBeHidden();
  await expect(page.locator('[data-account-row]')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-accounts-next')).toBeVisible();
  state.revoke(); await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-account-list')).toBeEmpty();
  await expect(page.locator('#admin-accounts-asof')).toBeEmpty();
  await expect(page.locator('#admin-accounts-next')).toBeHidden();
  expect(state.errors).toEqual([]);
});


test('1632 admin tabs support gamepad selection and one-step Back @desktop', async ({ page }) => {
  const pad = await installMenuPad(page);   // before the page opens
  const state = await setup(page, 'en');
  await openAdmin(page);
  await page.locator('#admin-tab-home').focus();
  await pad.tap(15);
  await expect(page.locator('#admin-tab-statistics')).toBeFocused();
  await pad.tap(0);
  await expect(page.locator('#admin-tab-statistics')).toHaveAttribute('aria-selected', 'true');
  await pad.tap(1);
  await expect(page.locator('#m-settings')).toBeVisible();
  expect(state.errors).toEqual([]);
});

for (const lang of ['de', 'en'] as const) {
  test(`2159 verified bot rates, sparse values, period and difficulty in ${lang} @desktop @mobile`, async ({ page }) => {
    const state = await setup(page, lang);
    await openAdmin(page);
    await page.locator('#admin-tab-statistics').click();
    const section = page.locator('#admin-bots');
    await expect(section).toContainText('10');
    await expect(section.locator('[data-bots-cell="classic-0"]')).toContainText('75');
    await expect(section.locator('[data-bots-cell="wall-1"]')).toContainText(lang === 'de' ? '100 %, kleine Stichprobe' : '100 %, small sample');
    await expect(section.locator('[data-bots-cell="wall-1"]')).toHaveClass(/admin-bots-small/);
    await expect(section.locator('#admin-bots-chart .chart-legend li')).toHaveCount(6);
    await page.locator('#admin-bots-level-2').click();
    await expect(page.locator('#admin-bots-level-2')).toBeFocused();
    await expect(page.locator('#admin-bots-level-2')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#admin-period-30').click();
    await expect(section.locator('[data-bots-cell="classic-0"]')).toContainText('44');
    await expect(page.locator('#admin-bots-level-2')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#admin-refresh').click();
    await expect(page.locator('#admin-bots-level-2')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    state.bots({ window: 'utc-days', minMatches: 10, days: [] });
    await page.locator('#admin-refresh').click();
    await expect(section.locator('table')).toHaveCount(0);
    await expect(section).toContainText(lang === 'de' ? 'Keine' : 'No verified');
    state.bots(undefined);
    await page.locator('#admin-refresh').click();
    await expect(section).toContainText(lang === 'de' ? 'Nicht verfügbar' : 'Unavailable');
    await expect(page.locator('#admin-tracking [data-live-visitors]')).toHaveText('4');
    expect(state.errors).toEqual([]);
  });
}

test('2374 published player names link to profiles, hidden and unpublished rows have no link @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en', true, true);
  await openAdmin(page);
  await page.locator('#admin-tab-accounts').click();
  const rows = page.locator('[data-account-row]');
  await expect(rows).toHaveCount(3);
  const link = rows.nth(0).getByRole('link', { name: 'Ada <Beach>', exact: true });
  await expect(link).toHaveAttribute('href', '#/p/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(rows.nth(1)).toContainText('Hidden Bea');
  await expect(rows.nth(1).locator('[data-account-hidden]')).toContainText('Hidden');
  await expect(rows.nth(1).getByRole('link')).toHaveCount(0);
  await expect(rows.nth(2).locator('[data-account-name], a')).toHaveCount(0);
  await expect(rows.nth(2)).toContainText('Unknown');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#admin-account-list').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('admin-account-names.png') });
  await link.click();
  await expect(page).toHaveURL(/#\/p\/AAAAAAAAAAAAAAAAAAAAAA$/);
  await expect(page.locator('#m-player .pcard-name')).toContainText('Ada <Beach>');
  expect(state.errors).toEqual([]);
});

/** The focus is there and stays: the menu moves it on, a moment later, from anything that is no control. */
async function settled(page: Page, target: string): Promise<void> {
  await expect(page.locator(target)).toBeFocused();
  await page.evaluate(() => new Promise(done => { setTimeout(done, 300); }));
  await expect(page.locator(target)).toBeFocused();
}
test('3096 the Feedback tab: ratings, pages, plain text and role loss @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  expect(state.hits.filter(h => h.includes('feedback'))).toEqual([]);
  await page.locator('#admin-tab-feedback').click();
  await expect(page.locator('#admin-feedback-body dd')).toHaveText(['4.4 / 5', '8']);
  await expect(page.locator('#admin-feedback-weeks > svg')).toBeVisible();
  await page.locator('[data-page="texts"]').click();
  const text = page.locator('#admin-feedback-body .ap-text');
  await expect(text.first()).toHaveText('<img src=x onerror=alert(1)> 0');
  await expect(page.locator('#admin-feedback-body img, #admin-feedback-body a')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const next = page.locator('#admin-feedback-next');
  await next.focus(); await page.keyboard.press('Enter');
  await expect(text).toHaveText(['Second page']);
  await settled(page, '#admin-tab-feedback');   // the last page has no button to go back to
  expect(state.hits.filter(h => h.startsWith('feedback?'))).toEqual(['feedback?kind=feedback', `feedback?kind=feedback&cursor=1793577600000_${reportId(11)}`]);
  state.revoke(); await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-feedback')).toBeHidden(); await expect(text).toHaveCount(0);
  expect(state.errors).toEqual([]);
});
test('3096 the replay of a bug report plays in the viewer and leads back to its report @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  await page.locator('#admin-tab-feedback').click(); await page.locator('[data-page="bugs"]').click();
  const watch = (n: number) => page.locator(`[data-replay="${reportId(n)}"]`), line = (n: number) => page.locator(`[data-replay-status="${reportId(n)}"]`);
  await watch(10).click(); await expect(line(10)).toHaveText('This replay is no longer there.');
  await watch(9).click(); await expect(line(9)).toHaveText('This version of the game cannot play the replay. The report comes from version 0.38.0.');
  const own = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => /replay/.test(key)).sort()));
  const before = await own();
  for (const leave of [() => page.locator('#replay-close').click(), () => page.goBack()]) {
    await watch(8).click();
    await expect(page.locator('#m-replay-viewer')).toBeVisible();
    await expect(page.locator('#m-replay-viewer button')).toHaveCount(6);   // transport, hide, show and Back: nothing to share, link or save
    await leave();
    await expect(page.locator('#m-replay-viewer')).toBeHidden();
    await settled(page, `[data-replay="${reportId(8)}"]`); await expect(watch(8)).toBeInViewport();
    await expect(page.locator('[data-page="bugs"]')).toHaveAttribute('aria-pressed', 'true');
  }
  expect(await own()).toBe(before);
  expect(state.hits.filter(h => h.startsWith('feedback?'))).toEqual(['feedback?kind=bug']);
  expect(state.errors).toEqual([]);
});
test('2982 the Playtest tab: loaded on demand, choices, pages, plain text and role loss @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  expect(state.hits).not.toContain('/api/admin/playtest');
  await page.locator('#admin-tab-playtest').click();
  await page.locator('#admin-playtest-view [data-view="votes"]').click();
  const crouch = page.locator('[data-move="crouch"]'), text = page.locator('.ap-text');
  await expect(crouch.locator('dd')).toHaveText('75%');
  await expect(page.locator('#admin-figures')).toBeEmpty();
  await expect(text).toContainText('<b>x</b> https://example.com');
  await expect(page.locator('#admin-playtest-body a, .ap-text *')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await text.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
  const touch = page.locator('#admin-playtest-controls [data-choice="touch"]');
  await touch.focus(); await page.keyboard.press('Enter');   // Safari gives a clicked button no focus
  await expect(crouch.locator('dd')).toHaveText('100%');
  await expect(touch).toHaveAttribute('aria-pressed', 'true');
  await expect(touch).toBeFocused();
  const next = page.locator('#admin-playtest-next');
  let release = (): void => {};
  const held = new Promise<void>(done => { release = done; });
  await page.route(/\/api\/admin\/playtest\?.*cursor=/, async route => { await held; await route.fallback(); });
  await next.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#admin-playtest-body')).toHaveAttribute('aria-busy', 'true');
  await expect(text).toContainText('https://example.com');   // the old list stays until the new one is there
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');   // no second request
  release();
  await expect(text).toHaveText('Second page');
  await expect(page.locator('#admin-playtest-next')).toBeHidden();
  await settled(page, '#admin-tab-playtest');   // the last page has no button to go back to
  expect(state.hits.filter(h => h.startsWith('playtest?'))).toEqual(['playtest?', 'playtest?controls=touch', 'playtest?controls=touch&cursor=1793577600000-1']);
  state.fail(); await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-playtest-status')).toHaveText('The votes could not be loaded. Please refresh again.');
  state.revoke(); await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-playtest')).toBeHidden();
  expect(state.errors).toEqual([]);
});

test('3007 the Connections tab: loaded on demand, says why our own relay runs, fails apart from the statistics, and goes with the role @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  expect(state.hits).not.toContain('/api/admin/connections');
  await page.locator('#admin-tab-connections').click();
  await expect(page.locator('.ac-note[data-relay-state]')).toContainText('the limit of the month is reached');
  await expect(page.locator('[data-estimate]')).toHaveText('350 GB');
  await expect(page.locator('[data-share]')).toHaveText('25%');
  await expect(page.locator('[data-connections="outcomes"] .ac-note')).toContainText('fewer than 100 connections');
  await expect(page.locator('#admin-connections .admin-referrers > div')).toHaveCount(14);
  await expect(page.locator('#admin-figures')).toBeEmpty();
  await page.locator('#admin-tab-home').click(); await page.locator('#admin-tab-connections').click();
  expect(state.hits.filter(h => h === '/api/admin/connections')).toHaveLength(1);
  state.fail(); await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-connections-status')).toHaveText('The connections could not be loaded. Please refresh again.');
  await expect(page.locator('#admin-connections-body')).toBeEmpty();
  state.revoke(); await page.locator('#admin-refresh').click();
  await expect(page.locator('#admin-connections')).toBeHidden();
  expect(state.errors).toEqual([]);
});

for (const lang of ['de', 'en', 'da', 'es', 'fr', 'it', 'pl', 'tr'] as const) test(`3007 tabs and the Connections tab fit narrow phones in ${lang} @mobile`, async ({ page }) => {
  await setup(page, lang);
  await openAdmin(page);
  await page.locator('#admin-tab-connections').click();
  await expect(page.locator('[data-estimate]')).toBeVisible();
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await page.locator('#admin-tabs [role=tab]').evaluateAll(tabs => tabs.filter(tab => {
      const text = document.createRange(); text.selectNodeContents(tab);
      const word = text.getBoundingClientRect(), own = tab.getBoundingClientRect(), row = tab.parentElement!.getBoundingClientRect();
      return text.getClientRects().length > 1 || word.left < own.left || word.right > own.right || own.right > row.right;
    }).map(tab => tab.textContent)), `${width}`).toEqual([]);
    // No word of a tile or a row is wider than its box, and none is broken in two.
    expect(await page.locator('#admin-connections :is(dt, dd, small, p, h3, h4)').evaluateAll(els => els.filter(el => {
      const wrap = el.style.overflowWrap; el.style.overflowWrap = 'normal';
      const wide = el.scrollWidth > el.clientWidth; el.style.overflowWrap = wrap; return wide;
    }).map(el => el.textContent)), `${width}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('2982 3096 the seven tabs stand in rows on phones, no word cut and each 44 px high to the finger, and in one row above @mobile', async ({ page }) => {
  await setup(page, 'fr');
  await openAdmin(page);
  await expect(page.locator('#admin-tabs [role=tab]')).toHaveCount(7);
  for (const [width, rows] of [[320, 3], [390, 2], [600, 2], [768, 1], [1280, 1]] as const) {
    await page.setViewportSize({ width, height: 700 });
    // The page follows a new window size a moment later.
    await expect.poll(() => page.locator('#admin-tabs [role=tab]').evaluateAll(tabs => new Set(tabs.map(tab => Math.round(tab.getBoundingClientRect().top))).size), { message: `rows at ${width}` }).toBe(rows);
    const seen = await page.locator('#admin-tabs [role=tab]').evaluateAll(tabs => {
      const box = tabs.map(tab => tab.getBoundingClientRect()), row = tabs[0]!.parentElement!.getBoundingClientRect();
      return {
        tops: box.map(b => Math.round(b.top)), height: Math.min(...box.map(b => Math.round(b.height))), inside: box.every(b => b.left >= row.left && b.right <= row.right), cut: tabs.filter(tab => tab.scrollWidth > tab.clientWidth).map(tab => tab.id),
        // 21 px above and below its middle a finger still meets the same tab. Whole pixels: near the edge of two rows WebKit rounds a fraction up to the next one.
        missed: tabs.flatMap((tab, i) => [-21, 21].map(dy => document.elementFromPoint((box[i]!.left + box[i]!.right) / 2, Math.floor((box[i]!.top + box[i]!.bottom) / 2) + dy))
          .filter(hit => hit !== tab).map(hit => `${tab.id}: ${hit?.id || hit?.className} (${Math.round(box[i]!.top)}, ${Math.round(box[i]!.height)})`)),
      };
    });
    expect(seen, `${width}`).toMatchObject({ inside: true, cut: [], missed: [] });
    if (rows > 1) {
      expect(seen.height, `height at ${width}`).toBeGreaterThanOrEqual(44);
      expect(new Set(seen.tops.slice(0, 3)).size, `first row at ${width}`).toBe(1);
    }
  }
});

for (const [status, target] of [[500, '#admin-refresh'], [429, '#admin-tab-playtest']] as const)
  test(`2982 after a failed next page (${status}) the focus is on a button that works @desktop`, async ({ page }) => {
    await setup(page, 'en');
    await openAdmin(page);
    await page.locator('#admin-tab-playtest').click();
  await page.locator('#admin-playtest-view [data-view="votes"]').click();
    const next = page.locator('#admin-playtest-next');
    let release = (): void => {};
    const held = new Promise<void>(done => { release = done; });
    await page.route(/\/api\/admin\/playtest\?.*cursor=/, async route => { await held; await route.fulfill({ status, headers: { 'Retry-After': '60' }, json: { error: 'failed' } }); });
    await expect(next).toBeVisible();
    await next.focus(); await page.keyboard.press('Enter');
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect.soft(next).toHaveCSS('opacity', '0.45');
    release();
    await expect(next).toBeHidden();
    await settled(page, target);
    await expect(page.locator(target)).toBeEnabled();
  });
test('3065 the Numbers page: a value out of range, a trial match with both sets, and the way back @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  await page.locator('#admin-tab-playtest').click();
  const power = page.locator('#an-spikePower'), row = page.locator('[data-number="spikePower"]'), tryIt = page.locator('#admin-numbers-try'), bar = page.locator('#trial-bar');
  await power.fill('250');
  await expect(row.locator('.an-foot span')).toHaveText('Only 100 to 200\u00a0%');
  await tryIt.click({ force: true });   // `aria-disabled` keeps it focusable, and a press must do nothing
  await expect(page.locator('#m-admin')).toBeVisible(); await expect(bar).toHaveCount(0);
  await power.fill('180');
  await expect(page.locator('#admin-numbers-status')).toHaveText('Changed numbers: 1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const saved = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => /stats|quest|playtest/.test(key)).sort()));
  const before = await saved(), hits = state.hits.length;
  await tryIt.click();
  await expect(bar).toBeVisible(); await expect(page.locator('#m-admin')).toBeHidden();
  await expect(page.locator('#trial-bar-name')).toHaveText('Trial match: new numbers');
  await page.locator('#trial-bar-swap').click();
  await expect(page.locator('#trial-bar-name')).toHaveText('Trial match: current numbers');
  await page.locator('#menubtn').click();   // paused: the other numbers start a new match, not the paused one
  await expect(page.locator('#m-pause')).toBeVisible();
  await page.locator('#trial-bar-swap').click();
  await expect(page.locator('#m-pause')).toBeHidden();
  await expect(page.locator('#trial-bar-name')).toHaveText('Trial match: new numbers');
  await page.locator('#trial-bar-back').click();
  await expect(bar).toBeHidden(); await expect(page.locator('#admin-numbers')).toBeVisible();
  await expect(power).toHaveValue('180');
  await settled(page, '#admin-numbers-try');
  expect(await saved()).toBe(before);
  expect(state.hits.slice(hits).filter(h => /matches|votes/.test(h))).toEqual([]);
  expect(state.errors).toEqual([]);
});
test('3065 an admin saves numbers, sees who changed what, meets the change of another admin, and loads an older set @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  await openAdmin(page);
  await page.locator('#admin-tab-playtest').click();
  const power = page.locator('#an-spikePower'), save = page.locator('#admin-numbers-save'), status = page.locator('#admin-numbers-status'), rows = page.locator('#admin-numbers-history li');
  await expect(status).toHaveText('No changes');
  await save.click({ force: true });
  expect(state.hits.filter(h => h.startsWith('save'))).toEqual([]);
  await power.fill('180'); await save.click();
  await expect(status).toHaveText('Set 2 is saved. New playtest matches use it within 1 minute. Matches that run keep their numbers.');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Mika <b>'); await expect(rows.first()).toContainText('160 → 180'); await expect(rows.first()).toContainText('Matches: 3');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Another admin saves meanwhile: this save is refused, the typed number stays, and the next one starts from the new set.
  state.sets.unshift({ set: 3, numbers: { ...MOVES_STANDARD, diveTicks: 30 } });
  await power.fill('190'); await save.click();
  await expect(status).toContainText('another admin changed the numbers');
  await expect(rows).toHaveCount(3); await expect(power).toHaveValue('190'); await expect(page.locator('#an-diveTicks')).toHaveValue('0.50');
  await save.click(); await expect(status).toContainText('Set 4 is saved');
  state.fail(); await power.fill('150'); await save.click();
  await expect(status).toContainText('Not saved: the server did not take the numbers'); await expect(power).toHaveValue('150');
  state.recover();
  await rows.locator('[data-load]').first().click();
  await expect(power).toHaveValue('160'); await settled(page, '#admin-numbers-save');
  await page.locator('#admin-playtest-view [data-view="votes"]').click();
  await page.locator('#admin-playtest-sets [data-set="2"]').click();
  await expect(page.locator('#admin-playtest-sets [data-set="2"]')).toHaveAttribute('aria-pressed', 'true');
  expect(state.hits.filter(h => h.startsWith('playtest?')).at(-1)).toBe('playtest?set=2');
  expect(state.hits.filter(h => h.startsWith('save'))).toEqual(['save 1', 'save 2', 'save 3', 'save 4']);
  expect(state.errors).toEqual([]);
});
test('3065 a trial given up shows its end, saves nothing and leads back to the numbers @desktop @mobile', async ({ page }) => {
  const state = await setup(page, 'en');
  // The tracker keeps its events for the last message of the page: `pagehide` sends them.
  await page.addInitScript(() => { const sent: string[] = []; Object.assign(window, { sentVisits: sent }); navigator.sendBeacon = (_url, body) => { void (body as Blob).text().then(text => { sent.push(text); }); return true; }; });
  const visits = async (): Promise<string> => { await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); }); await page.waitForTimeout(50); return page.evaluate(() => (window as unknown as { sentVisits: string[] }).sentVisits.join()); };
  await page.goto('/dist-cloud/index.html?wbdebug=1'); await expectBooted(page);
  await openAdmin(page); await page.locator('#admin-tab-playtest').click();
  const saved = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => /stats|quest|playtest|history|match/.test(key)).sort()));
  const before = await saved(), hits = state.hits.length;
  await page.locator('#admin-numbers-try').click();
  await expect(page.locator('#trial-bar')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.session().match.phase), { timeout: 15_000 }).toBe('play');
  await page.evaluate(() => { window.__wbDebug!.session().match.score[1] = 1; });   // before the first point giving up is only leaving
  await page.locator('#menubtn').click(); await page.locator('#p-main').click(); await page.locator('#m-pause [data-om-yes]').click();
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.session().match.phase)).toBe('over');
  await expect(page.locator('#trial-bar')).toBeVisible();
  await page.locator('#trial-bar-back').click();
  await expect(page.locator('#trial-bar')).toBeHidden(); await expect(page.locator('#admin-numbers')).toBeVisible();
  expect(await saved()).toBe(before);
  expect(state.hits.slice(hits).filter(h => /matches|votes/.test(h))).toEqual([]);
  expect(await visits()).not.toMatch(/match-(start|end)/);
  // The counter-check: a normal match against the bot is reported.
  await page.goto('/dist-cloud/index.html?wbdebug=1&next'); await expectBooted(page);
  await page.click('#m-playbig'); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.session().match.phase), { timeout: 15_000 }).toBe('play');
  expect(await visits()).toContain('match-start');
  expect(state.errors).toEqual([]);
});
test('3065 "Try it" says that a match is still open @desktop', async ({ page }) => {
  await setup(page, 'en');
  await page.goto('/dist-cloud/index.html?wbdebug=1'); await expectBooted(page);
  await openAdmin(page); await page.locator('#admin-tab-playtest').click(); await expect(page.locator('#admin-numbers-try')).toBeVisible();
  await page.evaluate(() => { window.__wbDebug!.session().match.phase = 'paused'; });
  await page.locator('#admin-numbers-try').click();
  await expect(page.locator('#admin-numbers-status')).toHaveText('The trial match did not start: another match is still open. End it first.');
  await expect(page.locator('#trial-bar')).toBeHidden();
});
test('3065 a trial whose code does not load says so @desktop', async ({ page }) => {
  const state = await setup(page, 'en');
  await page.goto('/dist-cloud/index.html?wbdebug=1'); await expectBooted(page);
  await openAdmin(page); await page.locator('#admin-tab-playtest').click();
  const tryIt = page.locator('#admin-numbers-try'), phase = () => page.evaluate(() => window.__wbDebug!.session().match.phase), code = '**/assets/playtest-*.js';
  await expect(tryIt).toBeVisible();
  let asked = 0, release = () => {};
  const released = new Promise<void>(resolve => { release = resolve; });
  await page.route(code, async route => { asked++; await released; await route.abort(); });
  await tryIt.click();
  await expect.poll(() => asked).toBeGreaterThan(0);
  release();
  await expect(page.locator('#admin-numbers-status')).toHaveText("Couldn't load this screen");
  await expect(page.locator('#trial-bar')).toBeHidden(); expect(await phase()).toBe('menu');
  expect(state.errors.filter(e => !/Failed to load|dynamically imported|ERR_FAILED|access control/i.test(e))).toEqual([]);
});
test('3065 a trial does not start when the page was left while its code loaded @desktop', async ({ page }) => {
  await setup(page, 'en');
  await page.goto('/dist-cloud/index.html?wbdebug=1'); await expectBooted(page);
  await openAdmin(page); await page.locator('#admin-tab-playtest').click();
  const tryIt = page.locator('#admin-numbers-try'), phase = () => page.evaluate(() => window.__wbDebug!.session().match.phase), code = '**/assets/playtest-*.js';
  await expect(tryIt).toBeVisible();
  let late = 0, go = () => {}; const gone = new Promise<void>(resolve => { go = resolve; });
  await page.route(code, async route => { late++; await gone; await route.continue(); });
  await tryIt.click(); await expect.poll(() => late).toBeGreaterThan(0);
  await page.locator('#admin-tab-home').click(); await expect(page.locator('#admin-numbers')).toBeHidden();
  go(); await page.waitForLoadState('networkidle');
  expect(await phase()).toBe('menu'); await expect(page.locator('#m-admin')).toBeVisible(); await expect(page.locator('#trial-bar')).toBeHidden();
});

// #3129: the admin texts are a file of their own, which only the admin screens fetch.
const ADMIN_TEXTS = /\/assets\/lang-(\w+)-admin-[\w-]{8}\.js$/;
/** An admin text that is shown as its key. */
const ADMIN_KEY = /\badmin\.[a-zA-Z]/;
test('3129 the admin texts come with the first admin screen, and Settings stays on show meanwhile @desktop', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; }), asked: string[] = [];
  await page.route(ADMIN_TEXTS, async route => { asked.push(ADMIN_TEXTS.exec(route.request().url())![1]!); await held; await route.continue(); });
  const state = await setup(page, 'de', true, false, '?wblazy=1');
  await openSettings(page);
  await expect(page.locator('#r-admin')).toContainText('Admin');
  await expect(page.locator('#r-admin')).not.toContainText(ADMIN_KEY);
  expect(asked).toEqual([]);
  await page.click('#settings-admin');
  await expect.poll(() => asked).toEqual(['de']);
  await expect(page.locator('#m-settings')).toBeVisible();   // no empty card while the texts are on their way
  await expect(page.locator('#m-admin')).toHaveCount(0);
  release();
  await expect(page.locator('#m-admin')).toBeVisible();
  await page.locator('#admin-tab-accounts').click();
  await expect(page.locator('#admin-figures')).toContainText('Historische Konten');
  expect(await page.locator('#m-admin').innerText()).not.toMatch(ADMIN_KEY);
  expect(state.errors).toEqual([]);
});

test('3129 a language change after the admin screen brings its texts along @desktop', async ({ page }) => {
  await setup(page, 'de', true, false, '?wblazy=1');
  await openAdmin(page);
  await expect(page.locator('#m-admin')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-settings')).toBeVisible();
  const asked = page.waitForRequest(request => ADMIN_TEXTS.exec(request.url())?.[1] === 'pl');
  await pickLang(page, 'Polish / Polski');
  await asked;
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await page.click('#settings-admin');
  await expect(page.locator('#m-admin')).toBeVisible();
  await page.locator('#admin-tab-accounts').click();
  await expect(page.locator('#admin-figures dt').first()).toBeVisible();
  const text = await page.locator('#m-admin').innerText();
  expect(text).not.toMatch(ADMIN_KEY);
  expect(text).not.toContain('Historische Konten');
});

test('3129 admin texts that fail to load say so, and the retry opens the screen @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await setup(page, 'de', true, false, '?wblazy=1');
  await page.route(ADMIN_TEXTS, route => route.abort('internetdisconnected'));
  await openAdmin(page);
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#m-admin')).toHaveCount(0);
  await page.unroute(ADMIN_TEXTS);
  await notice.locator('.toast-action').click();
  await expect(page.locator('#m-admin')).toBeVisible();
  expect(await page.locator('#m-admin').innerText()).not.toMatch(ADMIN_KEY);
});
