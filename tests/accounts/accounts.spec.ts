import { clickTile } from '../support/play-panel';
import { memoryWorld } from '../../packages/server/src/memory-world';
import { test, expect, type Page } from '../support/test';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildApp } from '../../packages/server/src/app';
import { testApp } from '../../packages/server/test/test-app';
import { createVapidKeys } from '../../packages/server/src/web-push';
import { memoryStore } from '../../packages/server/src/memory-store';
import { loadAuthPolicy } from '../../packages/server/src/auth-config';
import { dismissFullscreenOffer } from '../support/fullscreen-offer';
import { installMenuPad } from '../support/menu-pad';
import { CHALLENGE_DECLINE_PAIR_COOLDOWN_MS } from '../../packages/server/src/challenges';
import { openPlay, pickSetupInput } from '../visual/menu-entry';
import { cloudApp } from '../support/cloud-api';
import { initializeDeletionJournal } from '../../packages/server/src/deletion-journal';
import { CAREER_OPPONENTS } from '../../src/data/career';
import { IDLE_MS } from '../../src/app/account-schedule';
import { winningLog } from './winning-log';
import { driveLog } from '../fixtures/conformance/conformance';
import { replayToFinish, type PlaceFrames } from '../../src/sim/replay';
import { resimulate } from '../../src/profile/canonical-match';
import { seededRng } from '../../src/sim/rng';
import { MOVES } from '../../src/sim/moves';
import { installMoves } from '../../src/sim/moves-port';
import { TEAM } from '../../src/sim/team';
import { installTeam } from '../../src/sim/tower-port';
import type { MatchStartReply, MatchTicket, MatchVerdict } from '@wobble/shared/protocol';
import { tickHz } from '../../packages/server/src/match-endings';

// test day: the pages talk to a server that runs on the machine's clock (with the offsets below).
test.use({ testDay: null });

const port = Number(process.env.PORT ?? 20400);
const origin = `http://localhost:${port}`;
const root = resolve(process.env.ACCOUNT_TEST_BUILD ?? 'dist-cloud');
const mail: string[] = [];
const codes: string[] = [];
const signOutCodes: string[] = [];
let server: Awaited<ReturnType<typeof cloudApp>> | undefined;
let guestStore: ReturnType<typeof memoryStore>;
let api: Awaited<ReturnType<typeof buildApp>>;
let journalDirectory: string;
let authOffset: number;
let matchOffset: number;
let frozenAuthTime: number | undefined;
const requests: { method: string; path: string }[] = [];
const sessionRequests: { method: string; route: string; status: number }[] = [];
type Harness = import('./match-harness').AccountMatchTest;
const harness = <T>(page: Page, run: (h: Harness) => T) => page.evaluate(`(${run.toString()})(window.accountMatchTest)`) as Promise<Awaited<T>>;
/**
 * A polled read that the app's own reload may cut off. `expect.poll` stops at a read that throws, so a cut-off read answers with
 * a text no poll waits for: "not yet". Every other error still ends the poll.
 */
const acrossReload = <T>(read: Promise<T>): Promise<T | string> => read.catch((error: unknown) => {
  if (String(error).includes('Execution context was destroyed')) return 'read cut off by a reload';
  throw error;
});

/** How far the next noon UTC of `weekday` (0 is Sunday) lies ahead: always forward, so no client sees a server day before its own. */
function untilNoonOn(weekday: number): number {
  const noon = new Date(); noon.setUTCHours(12, 0, 0, 0);
  while (noon.getUTCDay() !== weekday || noon.getTime() < Date.now()) noon.setUTCDate(noon.getUTCDate() + 1);
  return noon.getTime() - Date.now();
}

test.beforeEach(async () => {
  mail.length = 0;
  codes.length = 0;
  signOutCodes.length = 0;
  requests.length = 0;
  sessionRequests.length = 0;
  authOffset = 0;
  matchOffset = 0;
  frozenAuthTime = undefined;
  journalDirectory = await mkdtemp(join(tmpdir(), 'wobble-browser-journal-w2-'));
  const journalPath = join(journalDirectory, 'journal.jsonl');
  await initializeDeletionJournal(journalPath);
  const deletion = { deletion: { journalPath } };
  // 2886 pays from the server's economy, so its world is live and open before the first sign-in.
  const run = /^(3162|3327) /.test(test.info().title), live = run || test.info().title.startsWith('2886');
  // The server's day decides the Weekend Bonus: each case names its day, so both run on every day of the week (#2900).
  if (live) matchOffset = untilNoonOn(test.info().title.endsWith('on the weekend') ? 6 : 3);
  // 3162 and 3327 read quest progress: the board is drawn from the day and the profile, so its case names both (a Wednesday).
  if (run) matchOffset = Date.UTC(2031, 0, 8, 12) - Date.now();
  const { store, auth } = memoryWorld(() => Date.now() + matchOffset, undefined, {}, { economyLive: live });
  if (live) await store.cutover.open(Date.now() + matchOffset);
  guestStore = store;
  api = await testApp({
    ...deletion,
    // 3210 needs a server that sends messages; the send itself goes nowhere.
    ...(test.info().title.startsWith('3210') ? { push: { keys: createVapidKeys(), send: async () => 'ok' as const } } : {}),
    // This spec exercises real ticket admission, upload and re-simulation in shadow economy.
    ...(test.info().title === '1725 career step syncs to a second device' || test.info().title.startsWith('2529') || test.info().title.startsWith('2788') || test.info().title.startsWith('2328 chosen-rule friend challenge') || test.info().title.startsWith('2886') || run || test.info().title.startsWith('2895') ? { matches: { enabled: true, newSeed: () => 11 } } : {}),
    requestLog: line => {
      const row = JSON.parse(line) as { method: string; route: string; status: number; session?: string };
      if (row.session) sessionRequests.push(row);
    },
    store: guestStore, newSecret: () => randomBytes(32).toString('base64url'),
    now: () => frozenAuthTime ?? Date.now() + authOffset + matchOffset,
    auth: { store: auth, policy: { ...loadAuthPolicy({}), origin, requestsPerAddress: 10 },
      mailer: { async sendLogin(_email, link, _purpose, code) { mail.push(link); codes.push(code ?? ''); }, async sendSignOutCode(_email, code) { signOutCodes.push(code); } } },
  });
  server = await cloudApp({ root, port, api, onApi: (method, path) => requests.push({ method, path }) });
});

test('223 deletion keeps local copies and disables other tabs and an offline browser after restart', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 } });
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await a.newPage(), second = await b.newPage();
    await profile(first, 'Keep after delete', true);
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(first);
    await confirmLink(first, await requestLink(first, 'delete@example.test'));
    await expect(first.locator('#m-profile1')).toContainText('Keep after delete');
    const oldAccount = (await (await a.request.get(origin + '/api/account')).json()).accountId as string;
    await profile(second, 'Earlier guest', true);
    await expect.poll(() => second.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    const oldBearer = (await second.evaluate(() => localStorage.getItem('bv.sync.token')))!;
    await account(second);
    await confirmLinkToPopup(second, await requestLink(second, 'delete@example.test'));
    await resolveConflict(second, 'other');
    await expect(second.locator('#m-profile1')).toContainText('Keep after delete');
    const sibling = await a.newPage(); await sibling.goto('/');
    await expect(sibling.locator('#m-profile1')).toContainText('Keep after delete');
    await goOffline(second);
    await renameFromMenu(second, 'Offline retained');

    await account(first);
    const beforeMail = mail.length;
    await expect(first.locator('#account-manage-head')).toBeVisible();
    await openManage(first);
    await expect(first.locator('#account-del')).toBeVisible();
    await first.locator('#account-del').click();
    await first.locator('#account-del-go').click();
    await expect.poll(() => mail.length).toBe(beforeMail + 1);
    const deletionLink = mail[beforeMail]!;
    // Scanning the URL cannot delete an account; final confirmation stays explicit.
    await a.request.get(deletionLink);
    expect((await a.request.get(origin + '/api/account')).status()).toBe(200);
    await first.goto(deletionLink);
    await expect(first).not.toHaveURL(/account-delete-token/);
    await expect(first.locator('#account-del-go')).toBeVisible();
    await first.screenshot({ path: test.info().outputPath('account-deletion-mobile.png') });
    const registrations = requests.filter(r => r.method === 'POST' && r.path === '/api/devices').length;
    const deleted = first.waitForResponse(response => response.url().endsWith('/account/delete'));
    await first.locator('#account-del-go').click();
    expect((await deleted).status()).toBe(204);
    await expect(first.locator('#account-del-text')).toContainText('online save deleted');
    expect((await a.request.get(origin + '/api/v4/sync', { headers: { Authorization: `Bearer ${oldBearer}` } })).status()).toBe(410);

    await first.reload();
    await expect(first.locator('#m-profile1')).toContainText('Keep after delete');
    await sibling.reload();
    await expect(sibling.locator('#m-profile1')).toContainText('Keep after delete');
    await b.setOffline(false);
    await second.reload();
    await expect(second.locator('#m-profile1')).toContainText('Offline retained');
    await account(second);
    await expect(second.locator('#account-hero')).toContainText('Keep your profiles safe');   // a guest again: no save status, the picture asks to sign in
    await expect(second.locator('#account-form')).toBeVisible();
    expect(requests.filter(r => r.method === 'POST' && r.path === '/api/devices')).toHaveLength(registrations);
    const afterDeletion = requests.map(r => r.method === 'POST' && r.path === '/api/account/delete').lastIndexOf(true);
    expect(requests.slice(afterDeletion + 1).filter(r => (r.method === 'POST' && r.path === '/api/v4/sync') || (r.method === 'PUT' && r.path === '/api/v4/account/saves'))).toEqual([]);

    // Reactivation is a new identity and a visible upload decision, never an automatic retry.
    await confirmLink(second, await requestLink(second, 'delete@example.test'), false);
    const freshAccount = (await (await b.request.get(origin + '/api/account')).json()).accountId as string;
    expect(freshAccount).not.toBe(oldAccount);
    expect(requests.filter(r => r.method === 'POST' && r.path === '/api/devices')).toHaveLength(registrations);
    await second.reload();
    await expect(second.locator('#m-profile1')).toContainText('Offline retained');
    await account(second);
    await expect(second.locator('#account-identity')).toContainText('Signed in as delete@example.test');
    await second.locator('[data-action="reactivate"]').click();
    // The fresh account is empty, so the sync takes the retained local save without asking.
    await expect.poll(() => acrossReload(second.evaluate(() => { const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.scope !== null && !r.disabled && r.accounts[r.scope]?.dirty === false; })), { timeout: 30_000 }).toBe(true);
    await accountAfterReload(second);
    await expect(second.locator('#account-status')).toContainText('Progress saved');
    expect(requests.filter(r => r.method === 'POST' && r.path === '/api/devices')).toHaveLength(registrations + 1);
    await expect(popupOf(second)).toBeHidden();
    await expect(second.locator('#m-profile1')).toContainText('Offline retained');
  } finally { await a.close(); await b.close(); }
});
test.afterEach(async () => {
  if (server) await server.close();
  await api?.close();
  if (journalDirectory) await rm(journalDirectory, { recursive: true, force: true });
});

/** A guest profile through onboarding. `played` gives it one lost game: a save without progress never reaches the popup (#2030). */
async function profile(page: Page, name: string, played = false): Promise<void> {
  await page.goto('/');
  await page.locator('#ob-new').click();
  await page.locator('#ob-name').fill(name);
  await page.locator('#ob-go').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.identities'))).toContain(name);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  if (played) {
    // The app stores the first statistics just after the profile list; written before them, the game below would be overwritten.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.stats.' + localStorage.getItem('bv.activeProfile')))).not.toBeNull();
    await page.evaluate(() => {
      const key = 'bv.stats.' + localStorage.getItem('bv.activeProfile');
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), games: 1, losses: 1 }));
    });
    await page.reload();
  }
  await dismissFullscreenOffer(page);
}
/** The conflict popup; a modal dialog, so nothing behind it can be clicked while it is open. */
const popupOf = (page: Page) => page.locator('#save-conflict');
/** Keeps one save in the open popup: the choice, then the confirm step. The app may reload; wait until the menu is back. */
async function resolveConflict(page: Page, keep: 'local' | 'other'): Promise<void> {
  const popup = popupOf(page);
  await popup.locator(`[data-keep="${keep}"]`).click();
  await popup.locator('[data-act="confirm"]').click();
  await expect(popup).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#m-profile1')).toBeVisible({ timeout: 20_000 });
}
/** Closes the open Account window or profile editor to the home screen; an editor opened from "My profile" stops on that card first. */
async function closeProfile(page: Page): Promise<void> {
  await page.locator(await page.locator('#m-account').isVisible() ? '#ac-back' : '#pf-back').click();
  await expect(page.locator('#m-account')).toBeHidden();
  await expect(page.locator('#m-profile')).toBeHidden();
  if (await page.locator('#m-me').isVisible()) await page.locator('#me-back').click();
}
/** Opens the menu under the home profile button and takes one of its rows; an open Account window is closed first. */
async function pickFromProfileMenu(page: Page, row: '#pm-me' | '#pm-account', timeout?: number): Promise<void> {
  if (await page.locator('#m-account').isVisible()) await closeProfile(page);
  if (!(await page.locator('#m-profiles').isVisible())) await page.locator('#m-profile1').click({ timeout });
  await page.locator(row).click({ timeout });
}
async function account(page: Page): Promise<void> {
  // The account card may already be open over the start menu, which is then hidden.
  await dismissFullscreenOffer(page, { menuMayBeCovered: true });
  // After a load or reload the app restores the open card from history a few ms after the load event. Judge the state again on each attempt instead of once, so a card that appears between the check and the click is taken as it is.
  await expect(async () => {
    // A panel that was just closed stays in the DOM for its 200 ms close animation and still reads as visible (#1116).
    await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0);
    if (await page.locator('#m-account').isVisible()) return;
    await pickFromProfileMenu(page, '#pm-account', 2000);
    await expect(page.locator('#m-account')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

test('223 email link signs in only the requesting browser and preserves the guest collection', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await a.newPage(); const second = await b.newPage();
    await profile(first, 'Local A');
    const before = await first.evaluate(() => localStorage.getItem('bv.identities'));
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    const deviceSecret = (await first.evaluate(() => localStorage.getItem('bv.sync.token')))!;
    const deviceId = (await guestStore.deviceBySecretHash(createHash('sha256').update(deviceSecret).digest('hex')))!;
    await expect.poll(async () => (await guestStore.since(deviceId, 0, 500)).docs.some(d => d.key.startsWith('profile:'))).toBe(true);

    await account(first);
    await first.locator('#account-email').fill('browser@example.test');
    await first.locator('#account-send').click();
    await expect(first.locator('#account-status')).toContainText('Check your email');
    await expect.poll(() => mail.length).toBe(1);
    // A scanner/navigation GET does not consume the token, nor authenticate either context.
    await b.request.get(mail[0]!);
    await second.goto(mail[0]!);
    await expect(second).not.toHaveURL(/account-token/);
    await expect(second.locator('[data-action="confirm"]')).toBeVisible();
    expect((await b.cookies()).some(c => c.name === 'wobble_session')).toBe(false);
    // The link was requested in context a: confirming in context b is refused and tells the user why.
    await second.locator('[data-action="confirm"]').click();
    await expect(second.locator('#account-status')).toContainText('right browser');
    expect((await b.cookies()).some(c => c.name === 'wobble_session')).toBe(false);
    expect((await a.request.get(origin + '/api/account')).status()).toBe(401);
    // Confirming where it was requested succeeds, and a replay is refused.
    await first.goto(mail[0]!);
    // The account is empty, so the sync takes the guest save and the app reloads for the new scope.
    const reloaded = first.waitForEvent('load', { timeout: 10_000 });
    await first.locator('[data-action="confirm"]').click();
    await reloaded;
    await accountAfterReload(first);
    await expect(first.locator('#account-identity')).toContainText('Signed in');
    expect((await a.cookies()).find(c => c.name === 'wobble_session')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/api' });
    expect((await b.request.get(origin + '/api/account')).status()).toBe(401);
    expect(await first.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
    expect(await first.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
    // The account took the guest save and linked this device; the old device cloud no longer accepts reads or uploads.
    await expect(guestStore.since(deviceId, 0, 500)).rejects.toThrow('account-linked');
    await closeProfile(first);
    await openEditor(first);
    await first.locator('#pf-name').fill('Still local');
    // The account holds the save now; the guest copy in bv.identities stays as it was.
    await expect.poll(() => first.evaluate(() => { const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return JSON.stringify(r.accounts[r.scope].collection); })).toContain('Still local');
    await expect(guestStore.since(deviceId, 0, 500)).rejects.toThrow('account-linked');
    await second.reload();
    await expect(second.locator('[data-action="confirm"]')).toBeHidden();
    const replay = await a.request.post(origin + '/api/account/confirm', {
      headers: { Origin: origin, 'X-Wobble-Confirm': '1' }, data: { token: new URL(mail[0]!).hash.split('=')[1].split('&')[0] },
    });
    expect(replay.status()).toBe(401);
  } finally { await a.close(); await b.close(); }
});


async function requestLink(page: Page, email: string): Promise<string> {
  const count = mail.length;
  await page.locator('#account-email').fill(email);
  await page.locator('#account-send').click();
  await expect.poll(() => mail.length).toBe(count + 1);
  return mail[count]!;
}

for (const signedIn of [false, true]) {
  for (const reason of ['used', 'expired'] as const) {
    test(`333 ${reason} link reports rejection with live session ${signedIn}`, async ({ browser }) => {
      const context = await browser.newContext({ locale: 'en-US' });
      try {
        const page = await context.newPage();
        await profile(page, 'Link recovery');
        await account(page);
        const original = await requestLink(page, 'rejection@example.test');
        await confirmLink(page, original);
        const identity = await page.locator('#account-identity').textContent();
        // Issuance does not require the UI's signed-out-only form.
        let link = original;
        if (reason === 'expired') {
          const issued = await context.request.post(origin + '/api/account/login', {
            headers: { Origin: origin }, data: { email: 'rejection@example.test' },
          });
          expect(issued.status()).toBe(202);
          link = mail.at(-1)!;
          expect(loadAuthPolicy({}).loginTtlMs).toBe(900000);
          authOffset += 900000;
        }
        if (!signedIn) {
          await context.clearCookies();
          // The browser has lost its session: the app notices on its next read and drops the account scope. Let that settle before the link arrives.
          // Dropping the scope reloads the app (the 401 on /api/account signs out, then bootstrap's `location.reload()`).
          // Wait for that second load: an evaluate still running in the old document dies with it (#2155).
          let loads = 0;
          const counted = (): void => { loads++; };
          page.on('load', counted);
          await page.goto('/');
          await expect.poll(() => loads, { timeout: 15_000 }).toBe(2);
          page.off('load', counted);
          await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.accounts.v1')!).scope), { timeout: 15_000 }).toBeNull();
        }
        await page.goto('about:blank');
        await page.goto(link);
        await expect(page).not.toHaveURL(/account-token/);
        await expect(page.locator('[data-action="confirm"]')).toBeVisible();
        const rejected = page.waitForResponse(response => response.url().endsWith('/account/confirm'));
        await page.locator('[data-action="confirm"]').click();
        const response = await rejected;
        expect(response.status()).toBe(401);
        const message = 'Sign-in link expired';
        await expect(page.locator('#account-status')).toContainText(message);
        await expect(page.locator('[data-action="confirm"]')).toBeHidden();
        await expect(page.locator('#account-send')).toBeVisible();
        await expect(page.locator('#account-identity')).toHaveText(signedIn ? identity! : 'You are playing as a guest.');
        // A cookie refresh on reopening the screen must not erase the link error.
        await closeProfile(page);
        await account(page);
        await expect(page.locator('#account-status')).toContainText(message);
        expect((await context.request.get(origin + '/api/account')).status()).toBe(signedIn ? 200 : 401);
        await confirmLink(page, await requestLink(page, 'rejection@example.test'));
        await expect(page.locator('#account-status')).not.toContainText(message);
      } finally { await context.close(); }
    });
  }
}
/** An Account window restored after a reload may not have read the session yet: opening it again reads it. */
async function accountAfterReload(page: Page): Promise<void> {
  await expect(page.locator('#boot-loading')).toHaveCount(0);
  await account(page);
  await reopenAccount(page);
}
async function reopenAccount(page: Page): Promise<void> {
  await closeProfile(page);
  await account(page);
}
/** Signs in where one side is empty or both saves are equal: the sync takes the save itself, and the app may reload for it. */
async function confirmLink(page: Page, link: string, synced = true): Promise<void> {
  await page.goto(link);
  // Taking a save changes the account scope, and the app reloads for it right after the select. A second sign-in
  // into the same account (equal saves, same scope) has nothing to take and does not reload.
  const reloaded = page.waitForEvent('load', { timeout: 6000 }).catch(() => null);
  await page.locator('[data-action="confirm"]').click();
  await reloaded;
  await accountAfterReload(page);
  await expect(page.locator('#account-identity')).toContainText('Signed in');
  if (!synced) return;
  await expect(page.locator('#account-status')).toContainText('Progress saved');
  // Wait for the upload itself, not only for the line.
  await expect.poll(() => acrossReload(dirtyOf(page))).toBe(false);
}
/** Signs in where both sides hold progress: the sync does not pick one, the popup opens in the menu. */
async function confirmLinkToPopup(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.locator('[data-action="confirm"]').click();
  await expect(popupOf(page)).toBeVisible({ timeout: 30_000 });
}

test('2529 measures a signed-in boot and the first 60 seconds', async ({ page }) => {
  test.setTimeout(100_000);
  await profile(page, 'Budget measurement');
  await account(page);
  await confirmLink(page, await requestLink(page, 'budget@example.test'));
  await closeProfile(page);
  // Start with a settled, linked save; the sample excludes onboarding and sign-in.
  sessionRequests.length = 0;
  const start = Date.now();
  await page.goto('/');
  await expect(page.locator('#boot-loading')).toHaveCount(0);
  await expect(page.locator('#m-profile1')).toContainText('Budget measurement');
  // Boot includes the asynchronous identity consumers, before the first idle save poll (15 s).
  await page.waitForTimeout(2000);
  const boot = [...sessionRequests];
  await page.waitForTimeout(Math.max(0, 60_000 - (Date.now() - start)));
  const routes = [...new Set(sessionRequests.map(r => `${r.method} ${r.route}`))].sort();
  const table = routes.map(route => ({ route, boot: boot.filter(r => `${r.method} ${r.route}` === route).length,
    first60s: sessionRequests.filter(r => `${r.method} ${r.route}` === route).length }));
  console.log('2529 measurement', JSON.stringify(table));
  await test.info().attach('session-requests.json', { body: JSON.stringify({ table, requests: sessionRequests }, null, 2), contentType: 'application/json' });
  expect(sessionRequests.filter(r => r.status === 429)).toEqual([]);
  expect(boot.some(r => r.route === '/account')).toBe(true);
  expect(sessionRequests.filter(r => r.route.endsWith('/saves/poll')).length).toBeGreaterThan(boot.filter(r => r.route.endsWith('/saves/poll')).length);
});

test('2529 ten reloads with three open tabs keep every session and passive read available', async ({ page, context }) => {
  test.setTimeout(100_000);
  await profile(page, 'Reload budget');
  await account(page);
  await confirmLink(page, await requestLink(page, 'reload-budget@example.test'));
  await closeProfile(page);
  // Every navigation lands in one server budget window, regardless of machine speed.
  frozenAuthTime = Date.now() + 60_000;
  sessionRequests.length = 0;
  const refusals: string[] = [];
  const sessionStatuses: number[] = [];
  context.on('response', response => { if (response.status() === 429 && response.url().includes('/api/')) refusals.push(response.url()); });
  const tabs = [page, await context.newPage(), await context.newPage()];
  for (const tab of tabs) { await tab.goto('/'); await tab.waitForLoadState('networkidle'); }
  for (let reload = 0; reload < 10; reload++) {
    const tab = tabs[reload % tabs.length]!;
    const session = tab.waitForResponse(r => r.url().endsWith('/api/account'));
    await tab.reload();
    sessionStatuses.push((await session).status());
    await expect(tab.locator('#boot-loading')).toHaveCount(0);
    await expect(tab.locator('#m-profile1')).toContainText('Reload budget');
    await tab.waitForLoadState('networkidle');
  }
  console.log('2529 reloads', JSON.stringify({ requests: sessionRequests.length, changes: sessionRequests.filter(r => !['GET', 'HEAD'].includes(r.method) && r.route !== '/account/heartbeat').length, sessionStatuses, refusals }));
  expect(sessionStatuses).toEqual(Array(10).fill(200));
  // Visit telemetry is a POST with its own unchanged IP cap (10/minute). AC-2 protects session/passive reads;
  // AC-4 forbids raising that independent cap. Keep its refusals in the measurement, outside the read assertion.
  expect(refusals.filter(url => new URL(url).pathname !== '/api/visit')).toEqual([]);
  expect(sessionRequests.filter(r => r.route === '/account').length).toBeGreaterThanOrEqual(13);
});
/** Opens the profile editor through "My profile"; a card restored from history is used as it is. */
async function openEditor(page: Page): Promise<void> {
  await dismissFullscreenOffer(page, { menuMayBeCovered: true });   // the profile card may already be open over the menu
  await expect(page.locator('#cardwrap.is-closing')).toHaveCount(0);   // a closing panel still reads as visible (#1116)
  if (await page.locator('#m-profile').isVisible()) return;
  if (!(await page.locator('#m-me').isVisible())) await pickFromProfileMenu(page, '#pm-me');
  await page.locator('#me-edit').click();
}
async function renameFromMenu(page: Page, name: string): Promise<void> {
  await openEditor(page);
  await page.locator('#pf-name').fill(name);
  await closeProfile(page);
}
/**
 * Cuts the page's network after one online open of the own card, whose code loads on first open. The idle prefetch cannot be
 * relied on for it: on a busy machine the menu's frames leave no idle time and it never starts (#2730).
 */
async function goOffline(page: Page): Promise<void> {
  await pickFromProfileMenu(page, '#pm-me');
  await page.locator('#me-back').click();
  await expect(page.locator('#m-me')).toBeHidden();
  await page.context().setOffline(true);
}

/** Whether the page's account save still has an upload pending. */
const dirtyOf = (page: Page) => page.evaluate(() => { const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.accounts[r.scope]?.dirty as boolean | undefined; });
/**
 * Runs the page's pending account timer now instead of waiting for it (#2345): the idle poll is up to IDLE_MS (15 s) away,
 * a write waits up to 5 s after the last refresh, an offline failure backs off 30 s. Real waits of those added up past the
 * test timeout. Each pass moves the clock by `ms`, which fires every timer due by then once, and checks `settled` briefly;
 * a timer armed while a request was still running is fired by the next pass.
 */
async function syncUntil(page: Page, settled: () => Promise<void>, ms = IDLE_MS): Promise<void> {
  await expect(async () => {
    await page.clock.fastForward(ms);
    await settled();
  }).toPass({ timeout: 20_000 });
}

test('223 two browsers both edit: the second one chooses in the popup, and the chosen save wins in both', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  // Before the first load: the account cloud's timers then run on the page clock, which runs in real time until a sync step moves it.
  await a.clock.install(); await b.clock.install();
  try {
    const first = await a.newPage(), second = await b.newPage();
    await profile(first, 'Account A', true);
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(first);
    await confirmLink(first, await requestLink(first, 'shared@example.test'));
    await expect(first.locator('#m-profile1')).toContainText('Account A');

    await profile(second, 'Device B', true);
    await expect.poll(() => second.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(second);
    const link = await requestLink(second, 'shared@example.test');
    await renameFromMenu(second, 'Local B');
    await confirmLinkToPopup(second, link);
    const popup = popupOf(second);
    await expect(popup.locator('[data-save="local"]')).toContainText('Local B');
    await expect(popup.locator('[data-save="other"]')).toContainText('Account A');
    // Keep, then Back: the confirm step names the save that goes, and Back changes nothing anywhere.
    const selections = requests.filter(r => r.path.endsWith('/select')).length;
    await popup.locator('[data-keep="other"]').click();
    await expect(popup).toContainText('deleted for good');
    await popup.locator('[data-act="back"]').click();
    await expect(popup.locator('[data-keep]')).toHaveCount(2);
    expect(requests.filter(r => r.path.endsWith('/select'))).toHaveLength(selections);
    expect(await second.evaluate(() => localStorage.getItem('bv.identities'))).toContain('Local B');
    await resolveConflict(second, 'other');
    await expect(second.locator('#m-profile1')).toContainText('Account A');
    await expect(popupOf(first)).toBeHidden();

    // B's choice increments the account revision even though the collection is unchanged.
    // Let A observe it before editing, otherwise this is a stale write/conflict test.
    const accountRevision = (page: Page) => page.evaluate(() => {
      const root = JSON.parse(localStorage.getItem('bv.accounts.v1')!);
      return root.accounts[root.scope].revision as number;
    });
    const selectedRevision = await accountRevision(second);
    await syncUntil(first, async () => { await expect.poll(() => accountRevision(first), { timeout: 2000 }).toBe(selectedRevision); });
    await renameFromMenu(first, 'Online A');
    // A uploads first, then B's next poll reads it.
    await syncUntil(first, async () => { await expect.poll(() => dirtyOf(first), { timeout: 2000 }).toBe(false); });
    await syncUntil(second, async () => { await expect(second.locator('#m-profile1')).toContainText('Online A', { timeout: 2000 }); });
    await goOffline(second);
    await renameFromMenu(second, 'Offline B');
    await renameFromMenu(first, 'Latest A');
    await account(first);
    // Wait for the upload itself, not only for the status line.
    await syncUntil(first, async () => { await expect.poll(() => dirtyOf(first), { timeout: 2000 }).toBe(false); });
    await b.setOffline(false);
    // Both changed: B's popup offers this device (Offline B) against the account (Latest A). B's push may have failed
    // offline, so its next refresh can be one backoff (2 × IDLE_MS) away.
    await syncUntil(second, async () => { await expect(popup).toBeVisible({ timeout: 2000 }); }, 2 * IDLE_MS);
    await expect(popup.locator('[data-save="local"]')).toContainText('Offline B');
    await expect(popup.locator('[data-save="other"]')).toContainText('Latest A');
    await resolveConflict(second, 'local');
    await expect(second.locator('#m-profile1')).toContainText('Offline B');
    await expect(first.locator('#account-identity')).toContainText('Signed in');
    await closeProfile(first);
    await syncUntil(first, async () => { await expect(first.locator('#m-profile1')).toContainText('Offline B', { timeout: 2000 }); });
  } finally { await a.close(); await b.close(); }
});

test('400 a rename before polling an unchanged account selection syncs without a conflict', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  let release = () => {}, caught = () => {};
  const released = new Promise<void>(resolve => { release = resolve; });
  const held = new Promise<void>(resolve => { caught = resolve; });
  try {
    const first = await a.newPage(), second = await b.newPage();
    await profile(first, 'Account A', true);
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(first);
    await confirmLink(first, await requestLink(first, 'before-poll@example.test'));
    await expect(first.locator('#m-profile1')).toContainText('Account A');

    await profile(second, 'Device B', true);
    await expect.poll(() => second.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(second);
    await confirmLinkToPopup(second, await requestLink(second, 'before-poll@example.test'));
    // Hold every save request of A (full read, `/poll` and upload) from before B's choice until A's rename is seen unsent.
    // Not earlier: the game gives up on a request after 15 s.
    await first.route('**/api/v4/account/saves**', async route => {
      caught();
      await released;
      await route.continue();
    });
    await resolveConflict(second, 'other');
    await expect(second.locator('#m-profile1')).toContainText('Account A');
    await renameFromMenu(first, 'Before poll A');
    await held;   // A tried to sync, so the state below is unsent because of the hold, not because the test looked early
    await expect.poll(() => first.evaluate(() => {
      const root = JSON.parse(localStorage.getItem('bv.accounts.v1')!);
      return { revision: root.accounts[root.scope].revision, dirty: root.accounts[root.scope].dirty };
    })).toEqual({ revision: 1, dirty: true });

    release();
    await account(first);
    await expect(first.locator('#account-status')).toContainText('Progress saved', { timeout: 15_000 });
    await expect(popupOf(first)).toBeHidden();
    await expect(second.locator('#m-profile1')).toContainText('Before poll A', { timeout: 20_000 });
  } finally { release(); await a.close(); await b.close(); }
});

test('223 a lost deletion response cannot resume uploads after browser restart', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await profile(page, 'Response lost');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(page);
    await confirmLink(page, await requestLink(page, 'lost-response@example.test'));
    await expect(page.locator('#m-profile1')).toContainText('Response lost');
    await account(page);
    const count = mail.length;
    await openManage(page);
    await page.locator('#account-del').click();
    await page.locator('#account-del-go').click();
    await expect.poll(() => mail.length).toBe(count + 1);
    await page.goto(mail[count]!);
    await expect(page.locator('#account-del-go')).toBeVisible();
    // The handler hands the real delete's status to the test; the test waits for that event, bounded by its own timeout.
    let settle!: { resolve: (status: number) => void; reject: (error: unknown) => void };
    const committed = new Promise<number>((resolve, reject) => { settle = { resolve, reject }; });
    await page.route('**/api/account/delete', async route => {
      try { settle.resolve((await route.fetch()).status()); } catch (error) { settle.reject(error); }
      await route.abort();
    });
    const registrations = requests.filter(r => r.method === 'POST' && r.path === '/api/devices').length;
    await page.locator('#account-del-go').click();
    expect(await committed).toBe(204);
    await page.reload();
    await expect(page.locator('#m-profile1')).toContainText('Response lost');
    await account(page);
    await expect(page.locator('#account-hero')).toContainText('Keep your profiles safe');   // a guest again: no save status, the picture asks to sign in
    await expect(page.locator('#account-form')).toBeVisible();
    expect(requests.filter(r => r.method === 'POST' && r.path === '/api/devices')).toHaveLength(registrations);
  } finally { await context.close(); }
});


test('223 same-origin completed matches and awards survive hydration and reload as explicit choices', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await context.newPage();
    await profile(first, 'Both matches');
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(first);
    await confirmLink(first, await requestLink(first, 'tabs@example.test'));
    await expect(first.locator('#m-profile1')).toContainText('Both matches');
    const second = await context.newPage(); await second.goto('/');
    await expect(second.locator('#m-profile1')).toContainText('Both matches');
    // Keep this race covered with slower renderer tasks, as in a loaded gate.
    for (const page of [first, second]) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    }
    await Promise.all([first, second].map(page => page.evaluate(() => {
      const test = (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest;
      test.holdMatch();
    })));
    const complete = (page: Page, winner: 0 | 1) => page.evaluate(w => (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.complete(w), winner);
    const won = await complete(first, 0);
    // Let the winning upload be acknowledged before creating the stale tab result. Otherwise the reload below
    // can abort that upload's response: picking the tab save then correctly opens a second, account conflict.
    await expect.poll(() => first.evaluate(() => {
      const root = JSON.parse(localStorage.getItem('bv.accounts.v1')!);
      return root.accounts[root.scope].dirty;
    })).toBe(false);
    const lost = await complete(second, 1);
    expect(won.games).toBe(1); expect(lost.games).toBe(1);
    expect(won.wins).toBe(1); expect(lost.losses).toBe(1);
    expect(won.xp).toBeGreaterThan(lost.xp); expect(won.gold).toBeGreaterThan(lost.gold);
    // Real menu hydration and a completely fresh tab must retain the completed losing-tab result too.
    await second.evaluate(() => (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.menu());
    await second.reload();
    await expect(second.locator('#m-profile1')).toContainText('Both matches');
    // The losing tab's finished result is a second save of this browser: the popup offers it against the saved one.
    await expect(popupOf(second)).toBeVisible({ timeout: 30_000 });
    await expect(popupOf(second).locator('[data-save="other"]')).toContainText('Progress from another tab');
    await resolveConflict(second, 'other');
    await expect(second.locator('#m-profile1')).toContainText('Both matches');
    const durableStats = () => second.evaluate(() => {
      const root = JSON.parse(localStorage.getItem('bv.accounts.v1')!);
      return root.accounts[root.scope].collection.find((doc: { key: string }) => doc.key.startsWith('stats:')).body;
    });
    await expect.poll(durableStats).toMatchObject({ wins: 0, losses: 1, xp: lost.xp, gold: lost.gold });
    await second.reload(); await expect(second.locator('#m-profile1')).toContainText('Both matches');
    await expect.poll(durableStats).toMatchObject({ wins: 0, losses: 1, xp: lost.xp, gold: lost.gold });
    await expect(popupOf(second)).toBeHidden();
  } finally { await context.close(); }
});


test('URL navigation consumes same-tab account fragments and retains a room through Account and onboarding', async ({ page }) => {
  await page.goto('/en/?room=K7QD#account-token=unused-login&account-delete-token=unused-deletion');
  await expect(page.locator('#m-account')).toBeVisible();
  await expect(page).not.toHaveURL(/account-token|account-delete-token|unused-/);
  expect(requests.filter(r => r.path === '/api/account/confirm' || r.path === '/api/account/delete')).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(/unused-/);
  await page.click('#ac-back');
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await page.click('#ob-new'); await page.fill('#ob-name', 'Invitation Player');
  await page.click('#ob-go');
  await expect(page.locator('#m-online-status')).toHaveJSProperty('hidden', false);
  // Wait for the asynchronous profile write before reloading this origin.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.identities'))).toContain('Invitation Player');
  // No signal server is needed: the failed attempt still proves the continuation was used once.
  await page.goto('/en/#/settings');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  for (const key of ['account-token', 'account-delete-token']) {
    await page.evaluate(key => { location.hash = `${key}=same-tab-secret`; }, key);
    await expect(page.locator('#m-account')).toBeVisible();
    await expect(page).not.toHaveURL(/same-tab-secret/);
    expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('same-tab-secret');
    await page.click('#ac-back');
    await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  }
  expect(requests.filter(r => r.path === '/api/account/confirm' || r.path === '/api/account/delete')).toEqual([]);
});

// The older writer uses a separate browser/device, never migrated same-origin storage.
test('273 save upgrade preserves bought equipment across old clients and a second device', async ({ browser }) => {
  const { oldProfile, oldSavePaths } = await import('./legacy-ball-client');
  const a = await browser.newContext({ locale: 'en-US' }), b = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await a.newPage(), second = await b.newPage();
    await first.addInitScript(({ profile }) => {
      if (!localStorage.getItem('bv.identities')) {
        localStorage.setItem('bv.identities', JSON.stringify([profile]));
        localStorage.setItem('bv.activeProfile', profile.id);
        localStorage.setItem('bv.stats.' + profile.id, JSON.stringify({ gold: 350, goldEarned: 350 }));
      }
    }, { profile: oldProfile() });
    // A slow boot, as in a loaded gate (#2456): the pill gets its text while the start menu is still hidden.
    const cdp = await a.newCDPSession(first);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
    // At 20x throttle the boot fills the pill 2.2 s after goto and shows the menu 0.9 s later (measured alone);
    // until then the pill reads "Profile" in its signed-out state. The default 5 s fails on a busy machine.
    await first.goto('/');
    await expect(first.locator('#m-profile1')).toContainText('Upgrade player', { timeout: 15_000 });
    // The fullscreen offer opens with the start menu; account() accepts a covered menu, so wait for the menu here.
    await expect(first.locator('#m-step1')).toHaveJSProperty('hidden', false, { timeout: 15_000 });
    await account(first);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await confirmLink(first, await requestLink(first, 'ball-upgrade@example.test'));
    await expect(first.locator('#m-profile1')).toContainText('Upgrade player');
    const session = await (await a.request.get(origin + '/api/account')).json();
    const token = await first.evaluate(() => {
      const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.accounts[r.scope].deviceToken as string;
    });
    const headers = { Origin: origin, Authorization: `Bearer ${token}`, 'X-CSRF-Token': session.csrfToken };
    const saved = await (await a.request.get(origin + '/api/v4/account/saves', { headers })).json();
    const collection = saved.account.collection as { key: string; body: Record<string, unknown> }[];
    const profileDoc = collection.find(d => d.key === 'profile:upgrade-p')!;
    expect(profileDoc.body).toMatchObject({ ball: 'ball:white', ballEquipmentVersion: 2 });
    expect(profileDoc.body.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'ball:white']);
    // The sign-in left the account card open; close it to reach the menu.
    await closeProfile(first);
    await first.locator('#m-inv1').click();
    await first.locator('[data-chip="ball"]').click();
    await expect(first.locator('#inv-gold')).toHaveText('350');
    await first.locator('.inv-main[data-part="ball:swirl"]').click();
    await expect(first.locator('#inv-buy')).toContainText('40');
    const preview = await first.evaluate(() => {
      const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.accounts[r.scope].collection;
    });
    expect(preview.find((d: { key: string }) => d.key === 'profile:upgrade-p').body.ball).toBe('ball:white');
    await first.locator('#inv-buy').click();
    await expect(first.locator('#inv-gold')).toHaveText('310');
    await expect(first.locator('.inv-main[data-part="ball:swirl"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(first.locator('#toast')).toContainText(/bought|purchased/i);
    // Selecting an already equipped ball and cancelling another preview spend nothing.
    await first.locator('.inv-main[data-part="ball:swirl"]').click();
    await first.locator('.inv-main[data-part="ball:beach"]').click();
    await first.locator('#inv-no').click();
    await expect(first.locator('#inv-gold')).toHaveText('310');
    await first.locator('#inv-back').click();
    await expect.poll(async () => {
      const reply = await (await a.request.get(origin + '/api/v4/account/saves', { headers })).json();
      const docs = reply.account.collection as { key: string; body: Record<string, unknown> }[];
      return [docs.find(d => d.key === 'profile:upgrade-p')?.body.ball, docs.find(d => d.key === 'stats:upgrade-p')?.body.gold];
    }).toEqual(['ball:swirl', 310]);
    const bought = (await (await a.request.get(origin + '/api/v4/account/saves', { headers })).json()).account;
    const oldDevice = await b.request.post(origin + '/api/devices');
    const oldSecret = (await oldDevice.json()).secret as string;
    const old = [{ key: 'profile:upgrade-p', body: oldProfile(2), updatedAt: 99999 }, { key: 'stats:upgrade-p', body: { gold: 350, goldEarned: 350 }, updatedAt: 99999 }];
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const [method, path] of oldSavePaths) {
        const reply = await b.request.fetch(origin + '/api' + path, { method,
          headers: { Origin: origin, Authorization: `Bearer ${oldSecret}` },
          ...(method === 'GET' ? {} : { data: { docs: old, collection: old, revision: bought.revision, choice: 'local', local: old } }),
        });
        expect(reply.status(), method + ' ' + path).toBe(426);
      }
      const after = await (await a.request.get(origin + '/api/v4/account/saves', { headers })).json();
      expect(after.account).toEqual(bought);
      await first.reload(); await account(first);
      await expect(first.locator('#account-status')).toContainText(/Progress saved/);
    }
    await profile(second, 'Second device', true); await account(second);
    await confirmLinkToPopup(second, await requestLink(second, 'ball-upgrade@example.test'));
    await resolveConflict(second, 'other');
    await expect(second.locator('#m-profile1')).toContainText('Upgrade player');
    await second.reload();
    const retained = await second.evaluate(() => {
      const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.accounts[r.scope].collection;
    });
    expect(retained.find((d: { key: string }) => d.key === 'profile:upgrade-p').body).toMatchObject({ ball: 'ball:swirl', inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'ball:white', 'ball:swirl'] });
    expect(retained.find((d: { key: string }) => d.key === 'stats:upgrade-p').body.gold).toBe(310);
  } finally { await a.close(); await b.close(); }
});

for (const reason of ['expiry', 'logout'] as const) {
  test(`424 ${reason} clears only the account save and re-login fetches the cloud without a choice`, async ({ browser }) => {
    const context = await browser.newContext({ locale: 'en-US' });
    try {
      const page = await context.newPage(); await profile(page, 'Original guest');
      await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
      const guestBefore = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => /^bv\.(identities|stats\.|streak\.)/.test(key))));
      await account(page); await confirmLink(page, await requestLink(page, 'session-loss@example.test'));
      await expect(page.locator('#m-profile1')).toContainText('Original guest');
      await renameFromMenu(page, 'Account cloud');
      await expect.poll(() => page.evaluate(() => {
        const root = JSON.parse(localStorage.getItem('bv.accounts.v1')!);
        return root.accounts[root.scope]?.dirty;
      })).toBe(false);
      await account(page);
      if (reason === 'expiry') {
        // Transport failure must leave the scoped account playable and intact. A signed-in player sees the save status,
        // not the failed read, so the proof is the failed request and the untouched scope. Reopening the window reads the session again.
        await page.route('**/api/account', route => route.abort());
        await Promise.all([page.waitForEvent('requestfailed', r => r.url().endsWith('/api/account')), reopenAccount(page)]);
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.accounts.v1')!).scope)).not.toBeNull();
        await page.unroute('**/api/account');
        authOffset += loadAuthPolicy({}).absoluteMs + 1;
        await reopenAccount(page);
      } else await page.locator('#account-logout').click();
      await expect.poll(() => acrossReload(scopeOf(page)), { message: 'the account scope is cleared' }).toBeNull();
      // The scope transition reloads the app; re-open the card if navigation returned to the menu.
      await expect(page.locator('#m-profile1')).toContainText('Original guest');
      if (await page.locator('#m-account').isHidden()) await account(page);
      await expect(page.locator('#account-status')).toContainText('Signed out');
      await expect(page.locator('#account-form')).toBeVisible();
      await expect(page.locator('#account-logout')).toBeHidden();
      await expect(page.locator('#m-profile1')).toHaveAttribute('aria-label', / · Only on this device$/);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.accounts.v1')!).accounts)).toEqual({});
      expect(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => /^bv\.(identities|stats\.|streak\.)/.test(key))))).toEqual(guestBefore);
      const selections = requests.filter(r => r.path.endsWith('/select')).length;
      await page.goto(await requestLink(page, 'session-loss@example.test'));
      await page.locator('[data-action="confirm"]').click();
      await expect(page.locator('#m-profile1')).toContainText('Account cloud');
      await expect(page.locator('#m-profile1')).toHaveAttribute('aria-label', / · Progress saved$/);
      expect(requests.filter(r => r.path.endsWith('/select'))).toHaveLength(selections);
      if (await page.locator('#m-account').isHidden()) await account(page);
      await expect(page.locator('#account-status')).toContainText('Progress saved');
      await expect(popupOf(page)).toBeHidden();
    } finally { await context.close(); }
  });
}

/** Opens "Manage account"; a fold that a step or an earlier press left open stays as it is. */
async function openManage(page: Page): Promise<void> {
  const head = page.locator('#account-manage-head');
  if (await head.getAttribute('aria-expanded') === 'false') await head.click();
}

/** Asks for the sign-out code in the open Account window; the warning and the field are then up, nothing is ended. */
async function askSignOutOthers(page: Page): Promise<string> {
  const count = signOutCodes.length;
  await openManage(page);
  await page.locator('#account-others').click();
  await page.locator('#account-others-go').click();
  await expect(page.locator('#account-others-warning')).toHaveText("You'll stay signed in here. Other devices may lose progress that hasn't synced. Offline devices will be signed out when they reconnect.");
  expect(signOutCodes).toHaveLength(count + 1);
  return signOutCodes[count]!;
}
const sessionStatus = async (context: import('@playwright/test').BrowserContext) => (await context.request.get(origin + '/api/account')).status();
const scopeOf = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('bv.accounts.v1')!).scope as string | null);

test('2649 signing out other devices keeps this one, ends an offline device on reconnect and brings no guest near the account', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' }), b = await browser.newContext({ locale: 'en-US' });
  await a.clock.install(); await b.clock.install();
  try {
    const here = await a.newPage(), lost = await b.newPage();
    for (const [page, name] of [[here, 'Account name'], [lost, 'Guest there']] as const) {
      await profile(page, name, page === here);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
      await account(page);
      await confirmLink(page, await requestLink(page, 'others@example.test'));
      await expect(page.locator('#m-profile1')).toContainText('Account name');
      await closeProfile(page);
    }
    const hereTab = await a.newPage(), lostTab = await b.newPage();
    for (const page of [hereTab, lostTab]) { await page.goto('/'); await expect(page.locator('#m-profile1')).toContainText('Account name'); }
    await dismissFullscreenOffer(lost); await goOffline(lost);
    await renameFromMenu(lost, 'Offline edit');

    // Cancel and a wrong code end nothing.
    await account(here);
    await askSignOutOthers(here);
    await here.locator('#account-others-cancel').click();
    await expect(here.locator('#account-others')).toBeFocused();
    const code = await askSignOutOthers(here);
    // Enter in the field does not pass the warning: only the button confirms.
    await here.locator('#account-others-code').fill(code);
    await here.locator('#account-others-code').press('Enter');
    expect(requests.filter(q => q.path.endsWith('/logout-others'))).toHaveLength(0);
    await here.locator('#account-others-code').fill(otherCode(code));
    await here.locator('#account-others-go').click();
    await expect(here.locator('#account-others-problem')).toContainText('That code is not right');
    expect([await sessionStatus(a), await sessionStatus(b)]).toEqual([200, 200]);

    // The answer gets lost on the way: the result is unknown, the code stays, the same button settles it.
    await here.route('**/api/account/logout-others', async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await here.locator('#account-others-code').fill(code);
    await here.locator('#account-others-go').click();
    await expect(here.locator('#account-others-problem')).toContainText('No answer from the server');
    await expect(here.locator('#account-others-code')).toHaveValue(code);
    await here.locator('#account-others-go').click();
    await expect(here.locator('#account-others-text')).toHaveText("The other devices are signed out. You're still signed in here.");
    expect([await sessionStatus(a), await sessionStatus(b)]).toEqual([200, 401]);

    // This device after a reload, and its other tab with a write.
    await here.reload(); await accountAfterReload(here);
    await expect(here.locator('#account-identity')).toContainText('Signed in');
    await dismissFullscreenOffer(hereTab);
    await renameFromMenu(hereTab, 'Renamed here');
    await syncUntil(hereTab, async () => { await expect.poll(() => dirtyOf(hereTab), { timeout: 2000 }).toBe(false); });

    // The other device: both tabs fall back to the guest save on their next request, the unsynced edit is gone.
    await b.setOffline(false);
    await syncUntil(lost, async () => { await expect.poll(() => scopeOf(lost), { timeout: 2000 }).toBeNull(); }, 2 * IDLE_MS);
    for (const page of [lost, lostTab]) {
      await syncUntil(page, async () => { await expect(page.locator('#m-profile1')).toContainText('Guest there', { timeout: 2000 }); });
      await expect(page.locator('#m-profile1')).toHaveAttribute('aria-label', / · Only on this device$/);
    }
    expect(await lost.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Account name|Offline edit|Renamed here/);

    // Signing in again brings the account back as it is on the server, without a choice.
    await account(lost);
    await confirmLink(lost, await requestLink(lost, 'others@example.test'));
    await expect(lost.locator('#m-profile1')).toContainText('Renamed here');
    await expect(popupOf(lost)).toBeHidden();
    expect(await sessionStatus(a)).toBe(200);
  } finally { await a.close(); await b.close(); }
});

test('2649 a save choice open on a signed-out device keeps both saves and returns after signing in again', async ({ browser }) => {
  await seededAccount(browser, 'choice@example.test', 'Account save', true);
  const a = await browser.newContext({ locale: 'en-US' }), b = await browser.newContext({ locale: 'en-US' });
  try {
    const here = await a.newPage(), lost = await b.newPage();
    await profile(here, 'Empty guest');
    await expect.poll(() => here.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(here); await confirmLink(here, await requestLink(here, 'choice@example.test'));
    await profile(lost, 'Played guest', true);
    await expect.poll(() => lost.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(lost); await confirmLinkToPopup(lost, await requestLink(lost, 'choice@example.test'));

    const code = await askSignOutOthers(here);
    await here.locator('#account-others-code').fill(code);
    await here.locator('#account-others-go').click();
    await expect(here.locator('#account-others-text')).toContainText('The other devices are signed out');

    // The stale choice reaches no account: the server refuses it, the guest save stays.
    const popup = popupOf(lost);
    await popup.locator('[data-keep="local"]').click();
    await popup.locator('[data-act="confirm"]').click();
    await expect(popup).toBeHidden({ timeout: 20_000 });
    await expect(lost.locator('#m-profile1')).toContainText('Played guest', { timeout: 20_000 });
    await expect(lost.locator('#m-profile1')).toHaveAttribute('aria-label', / · Only on this device$/, { timeout: 20_000 });

    await account(lost); await confirmLinkToPopup(lost, await requestLink(lost, 'choice@example.test'));
    await expect(popup.locator('[data-save="local"]')).toContainText('Played guest');
    await expect(popup.locator('[data-save="other"]')).toContainText('Account save');
    await resolveConflict(lost, 'other');
    await expect(lost.locator('#m-profile1')).toContainText('Account save');
  } finally { await a.close(); await b.close(); }
});

/** A player whose account already holds a profile, in their own browser context. */
async function seededAccount(browser: import('@playwright/test').Browser, email: string, name: string, played = false): Promise<void> {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await profile(page, name, played);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(page);
    await confirmLink(page, await requestLink(page, email));
    await expect(page.locator('#m-profile1')).toContainText(name);
  } finally { await context.close(); }
}
async function loginMail(page: Page, email: string): Promise<{ link: string; code: string }> {
  const count = mail.length;
  await page.locator('#ob-login').click();
  await page.locator('#ob-email').fill(email);
  await page.locator('#ob-login-send').click();
  await expect.poll(() => mail.length).toBe(count + 1);
  return { link: mail[count]!, code: codes[count]! };
}
const otherCode = (code: string): string => code === '000000' ? '000001' : '000000';

test('739 onboarding sign-in code loads the account profile without the profile form, only in the requesting browser', async ({ browser }) => {
  await seededAccount(browser, 'code@example.test', 'Code Origin');
  const b = await browser.newContext({ locale: 'en-US' }), other = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await b.newPage();
    await page.goto('/');
    await expect(page.locator('#m-onboard')).toBeVisible();
    const { link, code } = await loginMail(page, 'code@example.test');
    expect(code).toMatch(/^\d{6}$/);
    expect(link).not.toContain(code);
    await expect(page.locator('#ob-mail')).toBeVisible();
    await expect(page.locator('#ob-code')).toHaveAttribute('inputmode', 'numeric');
    await expect(page.locator('#ob-code')).toHaveAttribute('autocomplete', 'one-time-code');
    // Another browser holds no binding: the right code is refused there and nothing signs in.
    const foreign = await other.request.post(origin + '/api/account/login/code', { headers: { Origin: origin }, data: { code } });
    expect(foreign.status()).toBe(401);
    expect(await foreign.json()).toEqual({ error: 'expired' });
    expect((await other.cookies()).some(c => c.name === 'wobble_session')).toBe(false);
    // A wrong code shows an error and leaves the field usable.
    await page.locator('#ob-code').fill(otherCode(code));
    await page.locator('#ob-code-send').click();
    await expect(page.locator('#ob-login-status')).toContainText('not right');
    await expect(page.locator('#ob-code')).toBeEnabled();
    await expect(page.locator('#ob-code')).toBeFocused();
    // The right code, pasted with a space in the middle, ends onboarding with the account profile.
    await page.locator('#ob-code').fill(`${code.slice(0, 3)} ${code.slice(3)}`);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.locator('#ob-code-send').click()]);
    await expect(page.locator('#m-profile1')).toContainText('Code Origin');
    await expect(page.locator('#m-onboard')).toBeHidden();
    expect((await b.cookies()).find(c => c.name === 'wobble_session')).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api' });
    // The link of the same mail no longer works.
    const replay = await b.request.post(origin + '/api/account/confirm', { headers: { Origin: origin, 'X-Wobble-Confirm': '1' }, data: { token: decodeURIComponent(new URL(link).hash.split('=')[1]!.split('&')[0]!) } });
    expect(replay.status()).toBe(401);
  } finally { await b.close(); await other.close(); }
});

test('739 five wrong codes end the code and ask for a new mail', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await page.goto('/');
    const { code } = await loginMail(page, 'attempts@example.test');
    for (let i = 1; i <= 5; i++) {
      await page.locator('#ob-code').fill(otherCode(code));
      await page.locator('#ob-code-send').click();
      if (i < 5) await expect(page.locator('#ob-login-status')).toContainText('not right');
    }
    await expect(page.locator('#ob-login-status')).toContainText('Request a new mail');
    await expect(page.locator('#ob-login-form')).toBeVisible();
    await expect(page.locator('#ob-mail')).toBeHidden();
    // Even the right code is refused for this request now; the per-request limit and the rate budget both answer 429.
    const dead = await context.request.post(origin + '/api/account/login/code', { headers: { Origin: origin }, data: { code } });
    expect(dead.status()).toBe(429);
  } finally { await context.close(); }
});

test('739 account tab: the code signs the guest in and the sync takes the save', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await profile(page, 'Tab Guest');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(page);
    await requestLink(page, 'tab@example.test');
    await expect(page.locator('#account-code-form')).toBeVisible();
    await page.locator('#account-code').fill(otherCode(codes[0]!));
    await page.locator('#account-code-send').click();
    await expect(page.locator('#account-status')).toContainText('That code is not right');
    await expect(page.locator('#account-code')).toBeEnabled();
    await page.locator('#account-code').fill(`${codes[0]!.slice(0, 3)}-${codes[0]!.slice(3)}`);
    // A language-path history update is also a navigation; wait for the scope reload's document load.
    await Promise.all([page.waitForEvent('load'), page.locator('#account-code-send').click()]);
    await accountAfterReload(page);
    await expect(page.locator('#account-identity')).toContainText('Signed in as tab@example.test');
    await expect(page.locator('#account-code-form')).toBeHidden();
  } finally { await context.close(); }
});

test('877 sign-in link in a fresh browser: one confirm click loads the account profile', async ({ browser }) => {
  await seededAccount(browser, 'link@example.test', 'Link Origin');
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await b.newPage();
    await page.goto('/');
    await expect(page.locator('#m-onboard')).toBeVisible();
    const { link } = await loginMail(page, 'link@example.test');
    await page.goto(link);
    await expect(page.locator('[data-action="confirm"]')).toBeVisible();
    // The confirm is the only click: the account save is chosen by itself and the page reloads with it.
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.locator('[data-action="confirm"]').click()]);
    await expect(page.locator('#m-profile1')).toContainText('Link Origin');
    await expect(page.locator('#m-onboard')).toBeHidden();
  } finally { await b.close(); }
});

test('936 sign-in with guest progress opens the popup; a failed choice keeps both saves, a good one deletes the other', async ({ browser }) => {
  await seededAccount(browser, 'conflict@example.test', 'Cloud Player', true);
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await b.newPage();
    await profile(page, 'Guest Local', true);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    const secret = (await page.evaluate(() => localStorage.getItem('bv.sync.token')))!;
    const deviceId = (await guestStore.deviceBySecretHash(createHash('sha256').update(secret).digest('hex')))!;
    await expect.poll(async () => (await guestStore.since(deviceId, 0, 500)).docs.map(d => (d.body as { name?: string })?.name)).toContain('Guest Local');
    const deviceNames = async () => {
      // The guest endpoint refuses linked devices. Read their actual docs with the account session instead.
      const response = await b.request.get(origin + '/api/v4/account/saves', { headers: { Authorization: `Bearer ${secret}` } });
      expect(response.ok()).toBe(true);
      const reply = await response.json() as { device: { collection: { body: { name?: string } | null }[] } };
      return reply.device.collection.map(d => d.body?.name);
    };
    await account(page);
    await confirmLinkToPopup(page, await requestLink(page, 'conflict@example.test'));
    const popup = popupOf(page);
    await expect(popup.locator('[data-save="local"]')).toContainText('Guest Local');
    await expect(popup.locator('[data-save="other"]')).toContainText('Cloud Player');
    await expect(popup).toContainText('the other one is removed');

    // The server refuses the choice: nothing is deleted anywhere and the popup asks again.
    let refuse = true;
    await page.route('**/api/v4/account/saves/select', route => refuse ? route.fulfill({ status: 500, json: {} }) : route.continue());
    await popup.locator('[data-keep="other"]').click();
    await expect(popup).toContainText('deleted for good');
    await popup.locator('[data-act="confirm"]').click();
    await expect(popup.locator('[data-keep]')).toHaveCount(2);
    await expect(popup).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toContain('Guest Local');
    expect(await deviceNames()).toContain('Guest Local');

    // The same choice goes through once the server answers: the guest save is gone from the device and from the server.
    refuse = false;
    await popup.locator('[data-keep="other"]').click();
    await popup.locator('[data-act="confirm"]').click();
    await expect(popup).toBeHidden({ timeout: 20_000 });
    await expect(page.locator('#m-profile1')).toContainText('Cloud Player', { timeout: 20_000 });
    expect(await page.evaluate(() => localStorage.getItem('bv.identities') ?? '[]')).not.toContain('Guest Local');
    expect(await deviceNames()).not.toContain('Guest Local');
  } finally { await b.close(); }
});

test('936 a conflict that arises during a match waits for the menu', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await a.newPage(), second = await b.newPage();
    await profile(first, 'Account A', true);
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(first);
    await confirmLink(first, await requestLink(first, 'match@example.test'));
    await profile(second, 'Device B', true);
    await expect.poll(() => second.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(second);
    await confirmLinkToPopup(second, await requestLink(second, 'match@example.test'));
    await resolveConflict(second, 'other');
    // The choice reloads the app: the account name shows only after it, so the read below cannot be cut off.
    await expect(second.locator('#m-profile1')).toContainText('Account A');
    const accountRevision = (page: Page) => page.evaluate(() => { const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.accounts[r.scope].revision as number; });
    await expect.poll(() => accountRevision(first), { timeout: 30_000 }).toBe(await accountRevision(second));

    // B changes the save offline and is in a match; A changes it too and uploads.
    await goOffline(second);
    await renameFromMenu(second, 'Offline B');
    await harness(second, h => h.holdMatch());
    await renameFromMenu(first, 'Latest A');
    await expect.poll(() => first.evaluate(() => { const r = JSON.parse(localStorage.getItem('bv.accounts.v1')!); return r.accounts[r.scope]?.dirty; }), { timeout: 15_000 }).toBe(false);
    await b.setOffline(false);
    await expect.poll(() => harness(second, h => h.conflictOpen()), { timeout: 40_000 }).toBe(true);
    // The conflict is known, but a match is running: no popup.
    await expect(popupOf(second)).toBeHidden();
    // Back in the menu the popup opens.
    await harness(second, h => h.menu());
    await expect(popupOf(second)).toBeVisible({ timeout: 20_000 });
    await expect(popupOf(second).locator('[data-save="local"]')).toContainText('Offline B');
    await expect(popupOf(second).locator('[data-save="other"]')).toContainText('Latest A');
    // Deciding later closes it without a choice; the conflict stays and the account tab reopens it.
    await popupOf(second).locator('[data-act="later"]').click();
    await expect(popupOf(second)).toBeHidden();
    await account(second);
    await expect(second.locator('#account-status')).toContainText('Sync conflict');
    await second.locator('[data-action="resolve"]').click();
    await expect(popupOf(second)).toBeVisible();
  } finally { await a.close(); await b.close(); }
});

test('936 signing out after keeping the account leaves a playable device', async ({ browser }) => {
  await seededAccount(browser, 'signout@example.test', 'Cloud Keeper', true);
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await profile(page, 'Guest Gone', true);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(page);
    await confirmLinkToPopup(page, await requestLink(page, 'signout@example.test'));
    await resolveConflict(page, 'other');
    await expect(page.locator('#m-profile1')).toContainText('Cloud Keeper');
    await account(page);
    await Promise.all([page.waitForEvent('load', { timeout: 15_000 }), page.locator('#account-logout').click()]);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.accounts.v1')!).scope)).toBeNull();
    // Signed out: no account save, no popup, and the guest save that was deleted does not come back.
    await expect(popupOf(page)).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('bv.identities') ?? '[]')).not.toContain('Guest Gone');
    // The device is playable: either the greeting asks for a new profile, or an empty guest menu stands. Boot opens one of
    // them just before it removes #boot-loading: judging earlier sees neither and takes the menu branch (#2486).
    await expect(page.locator('#boot-loading')).toHaveCount(0);
    if (await page.locator('#m-onboard').isVisible()) {
      await page.locator('#ob-new').click();
      await page.locator('#ob-name').fill('Fresh Guest');
      await page.locator('#ob-go').click();
    }
    await expect(page.locator('#m-profile1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  } finally { await context.close(); }
});

// The career ladder (#1725) on an account: the step syncs like the other stats, a kept guest save brings its higher step, and a
// signed-in device pays no first-win gold of its own (only the server books it, once its economy is live).
type CareerStats = { careerStep?: number; gold: number; wins: number; careerGold: number };
const completeCareer = (page: Page, winner: 0 | 1, career: string | null) => page.evaluate(([w, c]) =>
  (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.complete(w, c) as Promise<CareerStats>, [winner, career] as const);
const holdCareer = (page: Page) => page.evaluate(() => (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.holdMatch());
const toMenu = (page: Page) => page.evaluate(() => (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.menu());
const accountStats = (page: Page) => page.evaluate(() => {
  const root = JSON.parse(localStorage.getItem('bv.accounts.v1') ?? 'null');
  return root?.accounts?.[root.scope]?.collection?.find((doc: { key: string }) => doc.key.startsWith('stats:'))?.body as CareerStats | undefined;
});
/** A guest browser that beats the first `steps` career opponents, signs in to `email` and keeps its own save in the popup. */
async function keptGuestCareer(browser: import('@playwright/test').Browser, email: string, steps: number) {
  await seededAccount(browser, email, 'Cloud Career', true);
  const b = await browser.newContext({ locale: 'en-US' });
  const page = await b.newPage();
  await profile(page, 'Guest Career');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
  await holdCareer(page);
  let guest: CareerStats | undefined;
  for (const o of CAREER_OPPONENTS.slice(0, steps)) guest = await completeCareer(page, 0, o.id);
  expect(guest?.careerStep).toBe(steps);
  // A guest owns its numbers: it paid each first-win gold itself (shown on the card).
  expect(guest?.careerGold).toBe(CAREER_OPPONENTS[steps - 1]!.firstWinGold);
  await toMenu(page);
  await account(page);
  await confirmLinkToPopup(page, await requestLink(page, email));
  const popup = popupOf(page);
  // The popup shows the career step of both saves.
  await expect(popup.locator('[data-save="local"]')).toContainText(`${steps}/20`);
  await expect(popup.locator('[data-save="other"]')).toContainText('0/20');
  // The kept name is the same before and after the reload, so wait for the load itself: the callers read the page next.
  await Promise.all([page.waitForEvent('load', { timeout: 20_000 }), resolveConflict(page, 'local')]);
  await expect(page.locator('#m-profile1')).toContainText('Guest Career', { timeout: 20_000 });
  return { b, page, guest: guest! };
}

test('1725 career step syncs to a second device', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' }), b = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await a.newPage();
    await profile(first, 'Career Sync');
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    await account(first);
    await confirmLink(first, await requestLink(first, 'career-sync@example.test'));
    const plain = await accountStats(first);
    // Hold the real server verdict: a local win must not advance before that reply reaches the app.
    let verdict: MatchVerdict | null = null;
    let releaseVerdict!: () => void;
    const heldVerdict = new Promise<void>(resolve => { releaseVerdict = resolve; });
    await first.route('**/api/account/matches/tickets/*/result', async route => {
      const reply = await route.fetch();
      verdict = await reply.json() as MatchVerdict;
      await heldVerdict;
      await route.fulfill({ response: reply });
    });
    const issued = first.waitForResponse(r => r.url().endsWith('/api/account/matches/tickets') && r.request().method() === 'POST');
    // The issue answer carries no seed: it comes with the start mark (#2706).
    const marked = first.waitForResponse(r => /\/api\/account\/matches\/tickets\/[^/]+\/start$/.test(r.url()) && r.request().method() === 'POST');
    await harness(first, h => h.startCareer('sunny'));
    const ticket = await (await issued).json() as MatchTicket;
    expect(ticket.career).toBe('sunny');
    expect(ticket).not.toHaveProperty('seed');
    const { seed } = await (await marked).json() as MatchStartReply;
    await expect.poll(() => harness(first, h => h.careerReady())).toBe(true);
    const log = winningLog(seed, ticket.rules, ticket.initialFrame);
    expect(replayToFinish(log).winner).toBe(0);
    // Account for the accelerated match on both server clocks; keep its real too-fast check and re-simulation enabled.
    matchOffset += Math.ceil(log.frames.length / tickHz(ticket.rules) * 1000) + 1_000;
    const won = await first.evaluate(frames =>
      (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.playCareer(frames), log.frames);
    expect(won.careerStep ?? 0).toBe(0);
    // Signed in: the first-win gold is the server's to book; the device neither pays nor shows it.
    expect(won.careerGold).toBe(0);
    expect(won.wins).toBe((plain?.wins ?? 0) + 1);
    await expect.poll(() => verdict).toMatchObject({ status: 'accepted', result: { winner: 0 } });
    releaseVerdict();
    await expect.poll(() => accountStats(first)).toMatchObject({ careerStep: 1 });
    await toMenu(first);
    await expect.poll(async () => (await accountStats(first))?.careerStep).toBe(1);
    const second = await b.newPage();
    await second.goto('/');
    await expect(second.locator('#m-onboard')).toBeVisible();
    const { link } = await loginMail(second, 'career-sync@example.test');
    await second.goto(link);
    await Promise.all([second.waitForNavigation({ waitUntil: 'load' }), second.locator('[data-action="confirm"]').click()]);
    await expect(second.locator('#m-profile1')).toContainText('Career Sync');
    await expect.poll(async () => (await accountStats(second))?.careerStep).toBe(1);
  } finally { await a.close(); await b.close(); }
});

test('2788 a match log refused at its first send shows the notice once and takes the shown reward back', async ({ page }) => {
  // The live economy, and a deploy that voided the ticket while the match ran.
  await page.route('**/api/account/economy/*', route => route.fulfill({ json: { live: true, gold: 0, xp: 0, owned: [], revision: 1 } }));
  let sends = 0, release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/account/matches/tickets/*/result', async route => {
    sends++; await held;
    await route.fulfill({ status: 409, json: { error: 'ticket-void' } });
  });
  await profile(page, 'Void Ticket');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
  await account(page);
  await confirmLink(page, await requestLink(page, 'void-ticket@example.test'));
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.economy.v1') ?? '')).toContain('revision');
  const issued = page.waitForResponse(r => r.url().endsWith('/api/account/matches/tickets') && r.request().method() === 'POST');
  const marked = page.waitForResponse(r => /\/api\/account\/matches\/tickets\/[^/]+\/start$/.test(r.url()) && r.request().method() === 'POST');
  await harness(page, h => h.startCareer('sunny'));
  const ticket = await (await issued).json() as MatchTicket, { seed } = await (await marked).json() as MatchStartReply;
  await expect.poll(() => harness(page, h => h.careerReady())).toBe(true);
  const log = winningLog(seed, ticket.rules, ticket.initialFrame);
  await page.evaluate(frames =>
    (window as unknown as { accountMatchTest: import('./match-harness').AccountMatchTest }).accountMatchTest.playCareer(frames), log.frames);
  await harness(page, h => { h.showResult(); });
  const notice = page.locator('.toast-item', { hasText: 'A result could not be booked' }), rewards = page.locator('#gameover .awards > *');
  await expect.poll(() => sends).toBe(1);
  await expect(page.locator('#gameover')).toBeVisible();
  await expect(rewards).toHaveCount(1);
  await expect(notice).toHaveCount(0);
  release();
  await expect(notice).toHaveCount(1);
  await expect(rewards).toHaveCount(0);
  expect(sends).toBe(1);
});

test('2687 an own set saved on one device is worn on a second device; without an account nothing is saved', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' }), b = await browser.newContext({ locale: 'en-US' });
  const slot = (page: Page, n: number) => page.locator(`.own-strip > .own:nth-child(${n})`);
  const openSets = async (page: Page) => { await page.locator('#m-inv1').click(); await page.locator('#inv-cats [data-chip="sets"]').click(); };
  try {
    const first = await a.newPage();
    await profile(first, 'Own Sets');
    await openSets(first);
    await expect(first.locator('.own-signin [data-own-signin]')).toBeVisible();
    await expect(first.locator('.own-strip')).toHaveCount(0);
    await first.locator('#inv-back').click();
    await account(first);
    await confirmLink(first, await requestLink(first, 'own-sets@example.test'));
    await first.goto('/');   // leaves the Account window
    await openSets(first);
    await expect(first.locator('.own-empty')).toHaveCount(5);
    await slot(first, 3).locator('button').click();
    await expect(slot(first, 3)).toHaveClass(/\bon\b/);
    // Another colour is worn and synced, so the set on the second device differs from what is worn there.
    await first.locator('#inv-cats [data-chip="color"]').click();
    await first.locator('#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part]:not([data-part="random"])').first().click();
    // Only the upload with the new colour counts: the one that carries the saved slot alone can still be under way.
    const recoloured = (put: { collection: { key: string; body: { color?: string; outfits?: ({ color: string } | null)[] } }[] }) =>
      put.collection.some(d => d.key.startsWith('profile:') && !!d.body.outfits?.[2] && d.body.outfits[2].color !== d.body.color);
    const pushed = first.waitForResponse(r => r.url().endsWith('/account/saves') && r.request().method() === 'PUT' && r.ok() && recoloured(r.request().postDataJSON()));
    await first.locator('#inv-buy').click();
    await pushed;
    const second = await b.newPage();
    await second.goto('/');
    await expect(second.locator('#m-onboard')).toBeVisible();
    const { link } = await loginMail(second, 'own-sets@example.test');
    await second.goto(link);
    await Promise.all([second.waitForNavigation({ waitUntil: 'load' }), second.locator('[data-action="confirm"]').click()]);
    await expect(second.locator('#m-profile1')).toContainText('Own Sets');
    await second.goto('/');
    await dismissFullscreenOffer(second);
    await openSets(second);
    await expect(second.locator('.own-empty')).toHaveCount(4);
    await expect(slot(second, 3)).not.toHaveClass(/own-empty|\bon\b/);
    await slot(second, 3).locator('button').click();
    await second.locator('#inv-buy').click();
    await expect(slot(second, 3)).toHaveClass(/\bon\b/);
  } finally { await a.close(); await b.close(); }
});

test('2687 keyboard and gamepad save, cancel and replace an own set without leaving the wardrobe', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage(), pad = await installMenuPad(page);
    await profile(page, 'Set Keys');
    await account(page);
    await confirmLink(page, await requestLink(page, 'set-keys@example.test'));
    await page.goto('/');
    await dismissFullscreenOffer(page);
    await page.locator('#m-inv1').click(); await page.locator('#inv-cats [data-chip="sets"]').click();
    const save = page.locator('[data-own-save]'), first = page.locator('[data-own="0"]'), empty = page.locator('.own-empty');
    for (const [press, left] of [[() => page.keyboard.press('Enter'), 4], [() => pad.tap(0), 4]] as const) {
      await save.focus(); await press();
      await expect(first).toBeFocused();
      await page.locator('#inv-no').focus(); await press();
      await expect(save).toBeFocused();
      await press(); await press();   // the first slot: empty in the first round, used in the second
      if (await page.locator('#inv-buy').isVisible()) { await page.locator('#inv-buy').focus(); await press(); }
      await expect(first).toBeFocused();
      await expect(empty).toHaveCount(left);
      await expect(page.locator('#inv-foot')).toBeHidden();
      // A used slot asks; Replace puts the focus back on it.
      await save.focus(); await press(); await press();
      await expect(page.locator('#inv-foot')).toContainText('Replace');
      await page.locator('#inv-buy').focus(); await press();
      await expect(first).toBeFocused();
      await expect(page.locator('#inv-grid')).toBeVisible();
    }
  } finally { await ctx.close(); }
});

test('2687 an open Sets tab shows the invitation when the first session answer arrives, and keeps the set on trial', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Late Answer');
    let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    await page.route('**/api/account', async route => { await held; await route.continue(); });
    await page.goto('/');
    await dismissFullscreenOffer(page);
    await page.locator('#m-inv1').click(); await page.locator('#inv-cats [data-chip="sets"]').click();
    await expect(page.locator('#inv-setsec-own')).toHaveCount(0);
    const set = page.locator('#inv-grid [data-buy-set]').first();
    await set.click();
    await expect(page.locator('#inv-foot')).toBeVisible();
    release();
    await expect(page.locator('[data-own-signin]')).toBeVisible();
    await expect(set).toBeFocused();
    await expect(page.locator('#inv-foot')).toBeVisible();
  } finally { await ctx.close(); }
});

test('2687 an account deleted elsewhere turns the slots of an open Sets tab into the invitation', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Set Deleted');
    await account(page);
    await confirmLink(page, await requestLink(page, 'set-deleted@example.test'));
    await page.goto('/');
    await dismissFullscreenOffer(page);
    await page.locator('#m-inv1').click(); await page.locator('#inv-cats [data-chip="sets"]').click();
    await expect(page.locator('.own-empty')).toHaveCount(5);
    await page.route('**/api/v4/account/saves**', route => route.fulfill({ status: 410, json: {} }));
    await page.locator('[data-own="0"]').click();   // the save goes out and meets the deletion
    await expect(page.locator('[data-own-signin]')).toBeFocused();
    await expect(page.locator('[data-own]')).toHaveCount(0);
  } finally { await ctx.close(); }
});

test('1725 save choice keeps the higher career step and pays nothing', async ({ browser }) => {
  const { b, page, guest } = await keptGuestCareer(browser, 'career-keep@example.test', 2);
  try {
    // The kept save carries its step and exactly the gold it had: the steps that arrive this way pay no first-win gold.
    await expect.poll(async () => (await accountStats(page))?.careerStep).toBe(2);
    expect((await accountStats(page))?.gold).toBe(guest.gold);
    await page.reload();
    await expect(page.locator('#m-profile1')).toContainText('Guest Career');
    expect(await accountStats(page)).toMatchObject({ careerStep: 2, gold: guest.gold });
  } finally { await b.close(); }
});

test('1725 replay of an imported career step pays no career gold', async ({ browser }) => {
  const { b, page } = await keptGuestCareer(browser, 'career-replay@example.test', 2);
  try {
    await expect.poll(async () => (await accountStats(page))?.careerStep).toBe(2);
    await holdCareer(page);
    const plain = await completeCareer(page, 0, null), replay = await completeCareer(page, 0, CAREER_OPPONENTS[0]!.id);
    // A replay of an imported opponent pays the match reward only: no first-win gold, no step.
    expect(replay.careerStep).toBe(2);
    expect(replay.wins).toBe(plain.wins + 1);
    expect(replay.careerGold).toBe(0);
    await toMenu(page);
    await expect.poll(async () => (await accountStats(page))?.careerStep).toBe(2);
  } finally { await b.close(); }
});

test('2521 reload on Friends waits for the session and opens Friends again', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  const notice = 'This destination is unavailable';
  try {
    const page = await ctx.newPage();
    await profile(page, 'Friend Reload');
    await account(page);
    await confirmLink(page, await requestLink(page, 'friend-reload@example.test'));
    await closeProfile(page);
    await page.evaluate(() => { location.hash = '#/friends'; });
    await expect(page.locator('#m-friends')).toBeVisible();
    // Hold the boot session request: until it answers, the address waits instead of routing a guest.
    let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    let asked = false;
    await page.route(/\/api\/account(?:\?|$)/, async route => { asked = true; await held; await route.continue(); });
    const entries = await page.evaluate(() => history.length);
    // The Friends code is a lazy chunk: wait for it, so the resume opens the screen at once (a cold open is the same rule, later).
    const chunk = page.waitForResponse(r => /\/assets\/friends-[^/]*\.js$/.test(r.url()));
    await page.reload();
    await expect.poll(() => asked).toBe(true);
    await expect(page.locator('body')).not.toContainText(notice);
    expect(new URL(page.url()).hash).toBe('#/friends');
    await chunk;
    release();
    await expect(page.locator('#m-friends')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#/friends');
    await expect(page.locator('body')).not.toContainText(notice);
    // The delayed open writes no entry of its own: the reload's one entry stays the only one, as for a direct open of a mounted screen.
    expect(await page.evaluate(() => history.length)).toBe(entries);
    // Back leaves the delayed Friends screen as it leaves a directly opened one.
    await page.locator('#fr-back').click();
    await expect(page.locator('#m-friends')).toBeHidden();
    await expect(page.locator('body')).not.toContainText(notice);
  } finally { await ctx.close(); }
});

test('2882 the leaderboard bar of a private profile leads to the visibility in the Account window, and Close leads back', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Bar Private', true);
    const openBoard = () => page.locator('#m-board1').click();
    await openBoard();
    await expect(page.locator('#lb-foot .lb-say')).toHaveText('Sign in and play Ranked to get on the list.');
    await expect(page.locator('#lb-foot button')).toHaveText('Sign in');
    await page.locator('#lb-back').click();
    await account(page);
    await confirmLink(page, await requestLink(page, 'bar-private@example.test'));
    await account(page);
    await page.locator('#account-vis .strip-opt', { hasText: 'Private' }).click();
    await expect(page.locator('#account-vis .strip-opt', { hasText: 'Private' })).toHaveAttribute('aria-pressed', 'true');
    await closeProfile(page);
    await openBoard();
    await expect(page.locator('#lb-foot .lb-say')).toHaveText('Your profile is not public. You are not on the list.');
    await expect(page.locator('#lb-foot .lb-value')).toHaveCount(0);
    await expect(page.locator('#m-leaderboard .chip')).toHaveCount(0);
    await page.locator('#lb-change').click();
    await expect(page.locator('#account-vis')).toBeInViewport();
    await page.locator('#account-vis .strip-opt', { hasText: 'Public' }).click();
    await page.locator('#ac-back').click();
    await expect(page.locator('#m-leaderboard')).toBeVisible();
    await expect(page.locator('#lb-play')).toHaveText('Play Ranked');
    await page.locator('#lb-back').click();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  } finally { await ctx.close(); }
});

test('3085 Ranking stands beside Goals in the bottom bar, opens the board, and Back returns to home with the focus on it', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Board Icon');
    const icon = page.locator('#m-board1');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAccessibleName('Ranking');
    // The bar flies in: judge its geometry once the entrance has settled.
    await expect.poll(async () => {
      const [goals, board] = await Promise.all([page.locator('#m-quests').boundingBox(), icon.boundingBox()]);
      return board!.x > goals!.x + goals!.width - 1 && Math.abs(board!.y - goals!.y) <= 1;
    }).toBe(true);
    await icon.click();
    await expect(page.locator('#m-leaderboard')).toBeVisible();
    await page.locator('#lb-back').click();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(icon).toBeFocused();
    // The Online tab has no leaderboard link any more; its tiles are the quick match, ranked, Invite a friend, 2v2 (#3000) and the tournament.
    await page.evaluate(() => { location.hash = '#/play'; });   // a new player's first PLAY starts the first career match instead
    await expect(page.locator('#m-sub')).toBeVisible();
    await expect(page.locator('#oc-leaderboard')).toHaveCount(0);
    await expect(page.locator('#mg-online .modebtn:not([hidden])')).toHaveCount(5);
  } finally { await ctx.close(); }
});

test('2521 an address change while the session loads drops the held Friends address', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Friend Step');
    await account(page);
    await confirmLink(page, await requestLink(page, 'friend-step@example.test'));
    await closeProfile(page);
    await page.evaluate(() => { location.hash = '#/friends'; });
    await expect(page.locator('#m-friends')).toBeVisible();
    let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    let asked = false;
    await page.route(/\/api\/account(?:\?|$)/, async route => { asked = true; await held; await route.continue(); });
    await page.reload();
    await expect.poll(() => asked).toBe(true);
    // The player goes elsewhere before the account is known (hashchange and popstate): that choice stands when the session arrives.
    await page.evaluate(() => { location.hash = '#/play'; });
    await expect(page.locator('#m-sub')).toBeVisible();
    const answered = page.waitForResponse(/\/api\/account(?:\?|$)/);
    release();
    await answered;
    // A negative check: give the account-ready step a moment to run, then the player must still be where they went.
    await page.waitForTimeout(500);
    await expect(page.locator('#m-friends')).toBeHidden();
    await expect(page.locator('#m-sub')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#/play');
  } finally { await ctx.close(); }
});

for (const late of [200, 401] as const) {
  test(`2521 a failed boot read keeps Friends held until the retry answers ${late}`, async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'en-US' });
    const notice = 'This destination is unavailable';
    try {
      const page = await ctx.newPage();
      await profile(page, `Friend Retry ${late}`);
      await account(page);
      await confirmLink(page, await requestLink(page, `friend-retry-${late}@example.test`));
      await closeProfile(page);
      await page.evaluate(() => { location.hash = '#/friends'; });
      await expect(page.locator('#m-friends')).toBeVisible();
      // The boot read gets a 429 (#2520); every later read gets the real session (200) or a definite 401.
      let reads = 0;
      await page.route(/\/api\/account(?:\?|$)/, async route => {
        reads++;
        if (reads === 1) await route.fulfill({ status: 429, body: '' });
        else if (late === 401) await route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' });
        else await route.continue();
      });
      await page.reload();
      await expect.poll(() => reads).toBe(1);
      // While who plays is unknown: the normal boot menu (no route ran yet, so `#m-step1` stays unrouted), the address kept, no notice.
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
      await expect(page.locator('#m-friends')).toBeHidden();
      expect(new URL(page.url()).hash).toBe('#/friends');
      await expect(page.locator('body')).not.toContainText(notice);
      // Going online wakes the retry at once instead of after its first wait.
      await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
      await expect.poll(() => reads, { timeout: 15_000 }).toBeGreaterThan(1);
      if (late === 200) {
        await expect(page.locator('#m-friends')).toBeVisible();
        expect(new URL(page.url()).hash).toBe('#/friends');
        await expect(page.locator('body')).not.toContainText(notice);
      } else {
        // A definite 401 is a signed-out player: the address opens the pitch (#2542), not the unavailable notice.
        await expect(page.locator('#m-friends')).toBeVisible();
        await expect(page.locator('#fr-body .fr-pitch #fr-signin')).toBeVisible();
        await expect(page.locator('body')).not.toContainText(notice);
        expect(new URL(page.url()).hash).toBe('#/friends');
      }
    } finally { await ctx.close(); }
  });
}

test('2542 a failed boot session read leaves the Friends card with the load error, and a later answer redraws it', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Friend Failed Read');
    await account(page);
    await confirmLink(page, await requestLink(page, 'friend-failed-read@example.test'));
    await closeProfile(page);
    let failing = true;
    await page.route(/\/api\/account(?:\?|$)/, async route => { if (failing) await route.fulfill({ status: 429, body: '' }); else await route.continue(); });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    // Who plays is unknown: the tile stays, without marks; its card says the friends could not load, not the pitch and not the lists.
    await expect(page.locator('#m-friends1')).toBeVisible();
    await expect(page.locator('#m-friends1-badge')).toBeHidden();
    await page.locator('#m-friends1').click();
    await expect(page.locator('#m-friends')).toBeVisible();
    await expect(page.locator('#fr-body .fr-status')).toHaveText('Could not load your friends.');
    await expect(page.locator('#fr-signin')).toHaveCount(0);
    await expect(page.locator('#fr-tabs')).toBeHidden();
    // A later answer (the retry) redraws the open card to the list.
    failing = false;
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
    await expect(page.locator('#fr-tabs')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#fr-signin')).toHaveCount(0);
  } finally { await ctx.close(); }
});

test('2521 a gamepad press while the session loads drops the held Friends address', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    await profile(page, 'Friend Pad');
    await account(page);
    await confirmLink(page, await requestLink(page, 'friend-pad@example.test'));
    await closeProfile(page);
    await page.evaluate(() => { location.hash = '#/friends'; });
    await expect(page.locator('#m-friends')).toBeVisible();
    // A scripted pad: none until the test presses a button that has no menu job (3), so only the press itself counts.
    await page.addInitScript(() => {
      const w = window as unknown as { testPad: Gamepad | null };
      w.testPad = null;
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [w.testPad] });
    });
    let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    let asked = false;
    await page.route(/\/api\/account(?:\?|$)/, async route => { asked = true; await held; await route.continue(); });
    await page.reload();
    await expect.poll(() => asked).toBe(true);
    await page.evaluate(() => {
      const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: i === 3, touched: i === 3, value: i === 3 ? 1 : 0 }));
      (window as unknown as { testPad: unknown }).testPad = { index: 0, id: 'test pad', mapping: 'standard', connected: true, timestamp: performance.now(), axes: [0, 0, 0, 0], buttons, vibrationActuator: null };
    });
    // The press lands on the next input poll; give it a few frames before the session answers.
    await page.evaluate(() => new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))); }));
    const answered = page.waitForResponse(/\/api\/account(?:\?|$)/);
    release();
    await answered;
    await page.waitForTimeout(500);
    await expect(page.locator('#m-friends')).toBeHidden();
  } finally { await ctx.close(); }
});

/** Two signed-in accounts in contexts of their own, friends with each other, both on a friends list that shows the other one online. */
async function signedInFriends(a: import('@playwright/test').BrowserContext, b: import('@playwright/test').BrowserContext, firstName: string, secondName: string) {
  const first = await a.newPage(), second = await b.newPage();
  for (const [page, name] of [[first, firstName], [second, secondName]] as const) {
    await profile(page, name, true);
    await account(page);
    await confirmLink(page, await requestLink(page, `${name.toLowerCase().replace(' ', '-')}@example.test`));
    await closeProfile(page);
  }
  const publicId = (page: Page) => page.evaluate(async () => {
    const token = localStorage.getItem('bv.sync.token');
    const response = await fetch('/api/account/board-entry', { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json() as { publicId?: string };
    return body.publicId ?? null;
  });
  await expect.poll(() => publicId(first)).not.toBeNull();
  await expect.poll(() => publicId(second)).not.toBeNull();
  const firstId = (await publicId(first))!, secondId = (await publicId(second))!;
  const command = (page: Page, path: string, body?: Record<string, string | boolean>, method = 'POST') => page.evaluate(async ({ path, body, method }) => {
    const authorization = `Bearer ${localStorage.getItem('bv.sync.token')}`;
    const session = await (await fetch('/api/account', { headers: { Authorization: authorization } })).json() as { csrfToken: string };
    const response = await fetch(`/api${path}`, { method, headers: { Authorization: authorization, 'X-CSRF-Token': session.csrfToken, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return response.status;
  }, { path, body, method });
  expect(await command(first, '/account/friends/requests', { publicId: secondId })).toBe(200);
  expect(await command(second, `/account/friends/requests/${firstId}/accept`)).toBe(204);
  // These are fresh, isolated contexts. Sign-in reloads can exhaust their local pass log before
  // publication; reset only that fixture log now and reload with an already-published entry.
  // The real server admission, WebSocket upgrade and all production budgets remain in force.
  for (const page of [first, second]) {
    await page.evaluate(() => { localStorage.removeItem('bv.presence.v1'); location.hash = '#/friends'; });
    await page.reload();
  }
  await Promise.all([first, second].map(page => expect(page.getByRole('list', { name: 'Online', exact: true })).toBeVisible({ timeout: 15_000 })));
  return { first, second, firstId, secondId, command };
}

test('3248 an invitation from the 2v2 room: declined, then accepted, and both play the match', async ({ browser }) => {
  test.setTimeout(55_000);
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const { first, second, secondId } = await signedInFriends(a, b, 'Duo Ada', 'Duo Ben');
    await first.locator('#fr-back').click();
    await openPlay(first);
    await clickTile(first, '#oc-team');
    const invite = first.locator(`#os-friends button[data-act="invite"][data-id="${secondId}"]`);
    await expect(invite).toBeEnabled({ timeout: 15_000 });
    await invite.click();
    await expect(second.locator('#fc-message')).toHaveText('2v2 with Duo Ada?');
    await second.locator('#fc-decline').click();
    await expect(first.locator('#os-friends .fr-status')).toHaveText('Duo Ben declined the challenge.');
    await expect(first.locator('#friend-challenge')).toBeHidden();
    await expect(first.locator('#os-code')).toHaveText(/^\w{4,}$/);
    await second.locator('#fc-dismiss').click();

    // The server pauses the same pair after a decline: its clock moves past that pause.
    authOffset += CHALLENGE_DECLINE_PAIR_COOLDOWN_MS + 1;
    await invite.click();
    await expect(second.locator('#fc-message')).toHaveText('2v2 with Duo Ada?');
    await second.locator('#fc-accept').click();
    // Both stand in the room the invitation reserved: each sees the other on the court.
    await expect(first.locator('#os-team .tm-place', { hasText: 'Duo Ben' })).toBeVisible({ timeout: 15_000 });
    await expect(second.locator('#os-team .tm-place', { hasText: 'Duo Ada' })).toBeVisible();
    await first.locator('#os-start').click();
    for (const page of [first, second]) await expect.poll(() => harness(page, h => h.online()), { timeout: 15_000 }).toMatchObject({ phase: 'playing' });
  } finally { await a.close(); await b.close(); }
});

test('2328 chosen-rule friend challenge starts both accounts through the unranked ticket path', async ({ browser }) => {
  test.setTimeout(55_000);
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const { first, second, firstId, secondId, command } = await signedInFriends(a, b, 'Challenge Ada', 'Challenge Ben');
    const firstChallenge = first.locator(`button[data-act="challenge"][data-id="${secondId}"]`);
    // A real sibling tab reports a match through the existing presence socket. Its account's menu
    // tab must update eligibility as well, then recover when the matching tab disconnects.
    const sibling = await a.newPage();
    // The ticket request needs the sibling's account session. A start before the session lookup settles plays without a
    // ticket (local profile only), and `careerReady` then never turns true. The tab reads the friends list only once the
    // session is applied, so that request is the state to wait for; the listener goes up before the page loads.
    const sessionApplied = sibling.waitForRequest(r => r.method() === 'GET' && new URL(r.url()).pathname === '/api/account/friends');
    await sibling.goto('/');
    await expect(sibling.locator('#m-profile1')).toContainText('Challenge Ada');
    await sessionApplied;
    // Alone these steps take 0.1 s (ticket issued) and 1.3 s (sibling boots, joins presence, reports the
    // match, the server pushes it to the other tab); the default 5 s is too short once the machine is busy.
    await harness(sibling, h => h.startCareer('sunny'));
    await expect.poll(() => harness(sibling, h => h.careerReady()), { timeout: 15_000 }).toBe(true);
    await expect(firstChallenge).toBeDisabled({ timeout: 15_000 });
    await expect(second.getByRole('list', { name: 'In a match', exact: true })).toBeVisible({ timeout: 15_000 });
    await sibling.close();
    await expect(firstChallenge).toBeEnabled({ timeout: 15_000 });
    // Hidden status is likewise account-wide, including the tab that did not change it.
    expect(await command(first, '/account/presence/settings', { showStatus: false }, 'PUT')).toBe(204);
    await expect(firstChallenge).toBeDisabled();
    expect(await command(first, '/account/presence/settings', { showStatus: true }, 'PUT')).toBe(204);
    await expect(firstChallenge).toBeEnabled();
    // Re-enter through the normal UI so both lists finish a fresh read before measuring the
    // challenge flow's strict no-extra-Friends-read window.
    for (const page of [first, second]) {
      await page.locator('#fr-back').click();
      const refreshed = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/account/friends');
      await page.locator('#m-friends1').click();
      const response = await refreshed;
      expect(response.status()).toBe(200);
      await response.finished();
      await expect(page.locator('#fr-body')).toHaveAttribute('aria-busy', 'false');
      await expect(page.getByRole('list', { name: 'Online', exact: true })).toBeVisible();
    }
    const challenge = first.locator(`button[data-act="challenge"][data-id="${secondId}"]`);
    await expect(challenge).toBeEnabled();
    await expect(second.locator(`button[data-act="challenge"][data-id="${firstId}"]`)).toBeEnabled();
    const readsBefore = requests.filter(r => r.method === 'GET' && r.path === '/api/account/friends').length;
    await challenge.click();
    await expect(first.locator('#friend-challenge')).toHaveAttribute('data-state', 'choosing');
    await expect(first.locator('#fc-rule-rules button').first()).toHaveAttribute('aria-pressed', 'true');
    // An unsent chooser has no server reservation: an incoming offer replaces it.
    await second.locator(`button[data-act="challenge"][data-id="${firstId}"]`).click();
    await expect(second.locator('#friend-challenge')).toHaveAttribute('data-state', 'choosing');
    await first.locator('#fc-send').click();
    await expect(first.locator('#friend-challenge')).toHaveAttribute('data-state', 'waiting');
    await expect(second.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
    await expect(second.locator('#fc-message')).toContainText('Challenge Ada');
    await expect(second.locator('#fc-rules')).toContainText('Standard');
    await expect(second.locator('#fc-unranked')).toContainText('Unranked');
    await first.locator('#fc-cancel').click();
    await expect(first.locator('#friend-challenge')).toHaveAttribute('data-state', 'cancelled');
    await first.locator('#fc-dismiss').click();
    await expect(challenge).toBeFocused();
    await expect(second.locator('#friend-challenge')).toHaveAttribute('data-state', 'cancelled');
    await second.locator('#fc-dismiss').click();
    await expect(second.locator('#friend-challenge')).toBeHidden();
    await challenge.click();
    await expect(first.locator('#fc-rule-rules button').first()).toHaveAttribute('aria-pressed', 'true');
    await first.locator('#fc-rule-speed button').last().click();
    await first.locator('#fc-rule-sets button').filter({ hasText: /^Best of 5$/ }).click();
    await first.locator('#fc-rule-rules button').last().click();
    await first.locator('#fccu-sets button').filter({ hasText: /^Best of 3$/ }).click();
    for (const [id, label] of [['fccu-points', /^to 5$/], ['fccu-touch', /^∞$/]] as const) {
      await first.locator(`#${id} [role="combobox"]`).click();
      await first.locator(`#${id} [role="option"]`).filter({ hasText: label }).click();
    }
    await first.locator('#tab-fccu-environment').click();
    await first.locator('#fccu-grav [role="combobox"]').click();
    await first.locator('#fccu-grav [role="option"]').nth(1).click();
    await first.locator('#fc-send').click();
    await expect(second.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
    await expect(second.locator('#fc-rules')).toContainText('Gravity: Moon');
    await expect(second.locator('#fc-rules')).toContainText('Best of 3');
    await second.locator('#fc-accept').click();
    for (const page of [first, second]) {
      await expect.poll(() => harness(page, h => h.online().phase)).toBe('playing');
      await expect.poll(() => harness(page, h => h.online().ticks)).toBeGreaterThan(0);
      const match = await harness(page, h => h.online());
      await expect(page).not.toHaveURL(/[?&]room=/);
      expect(match.seed).toBe(11);
      expect(match.rated).toBe(false);
      expect(match.rules).toMatchObject({ mode: 'online', turbo: true, setsMode: 5, custom: { on: true, sets: 3, points: 5, touches: 99, gravity: .7 } });
      await expect(page.locator('#friend-challenge')).toBeHidden();
    }
    expect((await harness(first, h => h.online())).rules).toEqual((await harness(second, h => h.online())).rules);
    expect((await harness(first, h => h.online())).side).toBe(0);
    expect((await harness(second, h => h.online())).side).toBe(1);
    expect(requests.some(r => r.method === 'POST' && r.path === '/api/account/matches/tickets')).toBe(true);
    expect(requests.some(r => r.method === 'POST' && /^\/api\/account\/matches\/tickets\/[^/]+\/join$/.test(r.path))).toBe(true);
    expect(requests.filter(r => r.method === 'GET' && r.path === '/api/account/friends')).toHaveLength(readsBefore);
  } finally { await a.close(); await b.close(); }
});

test('2895 a friend of one player watches a private match from the friends list, until the friendship ends', async ({ browser }) => {
  test.setTimeout(120_000);
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ locale: 'en-US' })));
  try {
    const [ada, ben, cleo] = await Promise.all(contexts.map(c => c.newPage())) as [Page, Page, Page];
    for (const [page, name] of [[ada, 'Watch Ada'], [ben, 'Watch Ben'], [cleo, 'Watch Cleo']] as const) {
      await profile(page, name, true);
      await account(page);
      await confirmLink(page, await requestLink(page, `${name.toLowerCase().replace(' ', '-')}@example.test`));
      await closeProfile(page);
    }
    const publicId = (page: Page) => page.evaluate(async () => {
      const response = await fetch('/api/account/board-entry', { headers: { Authorization: `Bearer ${localStorage.getItem('bv.sync.token')}` } });
      return ((await response.json()) as { publicId?: string }).publicId ?? null;
    });
    const command = (page: Page, method: string, path: string, body?: object) => page.evaluate(async ({ method, path, body }) => {
      const authorization = `Bearer ${localStorage.getItem('bv.sync.token')}`;
      const session = await (await fetch('/api/account', { headers: { Authorization: authorization } })).json() as { csrfToken: string };
      return (await fetch(`/api${path}`, { method, headers: { Authorization: authorization, 'X-CSRF-Token': session.csrfToken, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).status;
    }, { method, path, body });
    for (const page of [ada, ben, cleo]) await expect.poll(() => publicId(page)).not.toBeNull();
    const adaId = (await publicId(ada))!, benId = (await publicId(ben))!, cleoId = (await publicId(cleo))!;
    // Cleo is a friend of Ada only, not of Ben.
    for (const [friend, id] of [[ben, benId], [cleo, cleoId]] as const) {
      expect(await command(ada, 'POST', '/account/friends/requests', { publicId: id })).toBe(200);
      expect(await command(friend, 'POST', `/account/friends/requests/${adaId}/accept`)).toBe(204);
    }
    // As in the challenge test above: only the local pass log of these fresh contexts is reset.
    for (const page of [ada, ben, cleo]) {
      await page.evaluate(() => { localStorage.removeItem('bv.presence.v1'); location.hash = '#/friends'; });
      await page.reload();
    }
    const challenge = ada.locator(`button[data-act="challenge"][data-id="${benId}"]`), watch = cleo.locator(`button[data-act="watch"][data-id="${adaId}"]`);
    await expect(challenge).toBeEnabled({ timeout: 15_000 });
    await expect(cleo.locator(`button[data-act="challenge"][data-id="${adaId}"]`)).toBeEnabled({ timeout: 15_000 });
    await expect(watch).toHaveCount(0);
    // Standard rules: the room asks nobody who may watch, so the default counts.
    await challenge.click();
    await ada.locator('#fc-send').click();
    await ben.locator('#fc-accept').click();
    for (const page of [ada, ben]) await expect.poll(() => harness(page, h => h.online().phase), { timeout: 15_000 }).toBe('playing');

    await expect(watch).toBeVisible({ timeout: 15_000 });
    await expect(cleo.locator(`button[data-act="challenge"][data-id="${adaId}"]`)).toHaveCount(0);
    await watch.click();
    await expect(cleo.locator('#m-watch-view')).toBeVisible();
    await expect(cleo.locator('.live-pill .live-count b')).toHaveText('1', { timeout: 25_000 });
    for (const page of [ada, ben]) await expect(page.locator('#match-viewers b')).toHaveText('1', { timeout: 15_000 });

    expect(await command(ada, 'DELETE', `/account/friends/${cleoId}`)).toBe(204);
    await expect(cleo.locator('#wv-end-title')).toHaveText('No longer live', { timeout: 15_000 });
    await cleo.locator('#wv-list').click();
    await expect(cleo.locator('#wl-none .wl-line')).toBeVisible({ timeout: 25_000 });
    await expect(cleo.locator('#wl-grid [data-live]')).toHaveCount(0);
    for (const page of [ada, ben]) expect((await harness(page, h => h.online())).phase).toBe('playing');
  } finally { await Promise.all(contexts.map(c => c.close())); }
});

for (const day of ['on a weekday', 'on the weekend'] as const) test(`2886 an online match and its rematch pay both signed-in players what the result screen shows ${day}`, async ({ browser }) => {
  test.setTimeout(240_000);   // two real matches to five points, about 30 s each
  const a = await browser.newContext({ locale: 'en-US' }), b = await browser.newContext({ locale: 'en-US' });
  let stirring: ReturnType<typeof setInterval> | undefined;
  try {
    const host = await a.newPage(), guest = await b.newPage(), pages = [host, guest];
    for (const [page, name, email] of [[host, 'Paid Host', 'paid-host@example.test'], [guest, 'Paid Guest', 'paid-guest@example.test']] as const) {
      await profile(page, name, true);
      await account(page);
      await confirmLink(page, await requestLink(page, email));
      await closeProfile(page);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.economy.v1') ?? '')).toContain('revision');
    }
    const seats = await Promise.all(pages.map(async page => ({
      page, accountId: (await (await page.request.get(origin + '/api/account')).json() as { accountId: string }).accountId,
      profileId: (await page.evaluate(() => localStorage.getItem('bv.activeProfile')))!,
    })));
    const booked = async (s: (typeof seats)[number]) => { const e = await guestStore.ledger.profileEconomy(s.accountId, s.profileId); return { gold: e.gold, xp: e.xp }; };
    /** What the result card of this player promises: the totals, plus the gold it lists on lines of its own. */
    const shown = async (page: Page) => {
      const card = page.locator('#online-end .award');
      await expect(card).toHaveCount(1);
      return card.evaluate(el => {
        const sum = (selector: string) => [...el.querySelectorAll(selector)].reduce((n, line) => n + Number(/\d+/.exec(line.textContent ?? '')?.[0] ?? 0), 0);
        return { gold: sum('.awtotals .gold, .levelgold, .firstwingold'), xp: sum('.awtotals .plus:not(.gold)') };
      });
    };

    for (const page of pages) { await openPlay(page); await clickTile(page, '#oc-friend'); await expect(page.locator('#m-online')).toBeVisible(); }
    await host.locator('#ol-rules button').last().click();
    await pickSetupInput(host.locator('#olcu-points'), /^to 5$/);
    // Without a two-point lead: idle players take turns at scoring, so a lead of two might never come.
    await host.locator('#ol-custom .row', { hasText: 'Lead' }).locator('.strip-opt', { hasText: 'Any' }).click();
    await host.locator('#ol-create').click();
    await expect(host.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    await guest.locator('#ol-tab-join').click(); await guest.locator('#ol-code').fill((await host.locator('#os-code').textContent())!);
    await guest.locator('#ol-join').click();
    await expect(host.locator('#os-start')).toBeVisible({ timeout: 20_000 });
    await host.locator('#os-start').click();
    // A short press now and then is real activity (no AFK end) and hardly moves the player, so the points fall by themselves.
    stirring = setInterval(() => { for (const p of pages) void p.keyboard.press('d', { delay: 250 }).catch(() => {}); }, 4_000);

    const promised = seats.map(() => ({ gold: 0, xp: 0 }));
    let levelUps = 0;
    for (const match of [1, 2]) {
      for (const page of pages) await expect(page.locator('#online-end')).toBeVisible({ timeout: 90_000 });
      for (const [i, s] of seats.entries()) {
        const card = await shown(s.page);
        expect(card.xp).toBeGreaterThan(0);
        await expect(s.page.locator('#online-end .award .weekend')).toHaveCount(day === 'on the weekend' ? 1 : 0);
        levelUps += await s.page.locator('#online-end .award .levelgold').count();
        promised[i]!.gold += card.gold; promised[i]!.xp += card.xp;
        await expect.poll(() => booked(s), { timeout: 20_000 }).toEqual(promised[i]);
        // Quests and achievements count the match for the profile that played it.
        expect((await guestStore.achievements.progress(s.accountId, s.profileId)).progress?.counters.games).toBe(match);
        expect((await guestStore.quests.state(s.accountId, s.profileId))?.settlementSequence).toBe(match);
        // Nothing is paid twice: one match row per ticket.
        expect((await guestStore.ledger.entries(s.accountId)).filter(e => e.source === 'match')).toHaveLength(match);
      }
      if (match === 2) break;
      for (const page of pages) await page.locator('#oe-rematch').click();
      for (const page of pages) await expect(page.locator('#online-end')).toBeHidden({ timeout: 20_000 });
    }
    // The doubled XP reaches level 2 within the two matches: without a level-up line this case would not test its gold (#2900).
    if (day === 'on the weekend') expect(levelUps).toBeGreaterThan(0);
  } finally { clearInterval(stirring); await a.close(); await b.close(); }
});

test('3210 a tapped message opens the friend requests, and the settings have the Alerts tab', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await profile(page, 'Tapper', true);
    await account(page);
    await confirmLink(page, await requestLink(page, 'push-tap@example.test'));
    await page.goto('/#push=friends');
    await expect(page.locator('#m-friends')).toBeVisible();
    await expect(page.locator('#fr-tab-requests')).toHaveAttribute('aria-selected', 'true');
    await expect(page).not.toHaveURL(/push=/);
    await page.goto('/');
    await page.locator('#settings-button').click();
    await page.locator('#settings-tab-alerts').click();
    // The main switch stands there in every case of a signed-in device; a refused permission adds its hint to the same card.
    await expect(page.locator('#al-main')).toBeVisible();
  } finally { await context.close(); }
});

test('3210 a host who closed the game comes back to the waiting room and meets the guest', async ({ browser }) => {
  test.setTimeout(150_000);
  const a = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 } }), b = await browser.newContext({ locale: 'en-US' });
  try {
    // The test browser has no push service: a device that already takes messages stands in.
    await a.addInitScript(keys => {
      const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/returning-host', toJSON: () => ({ keys }), unsubscribe: async () => true };
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
      PushManager.prototype.getSubscription = async () => subscription as unknown as PushSubscription;
      PushManager.prototype.subscribe = async () => subscription as unknown as PushSubscription;
    }, { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' });
    const host = await a.newPage(), guest = await b.newPage();
    await profile(host, 'Away Host', true);
    await account(host);
    await confirmLink(host, await requestLink(host, 'away-host@example.test'));
    await closeProfile(host);
    // A test build registers the service worker only when the address asks for it, and after the first boot with a profile.
    await host.goto('/?wbsw=1');
    await host.evaluate(async () => { await navigator.serviceWorker.ready; });
    // A device takes messages only after the player's own switch.
    await host.locator('#settings-button').click();
    await host.locator('#settings-tab-alerts').click();
    const main = host.locator('#c-al-main button');
    await main.click();
    await expect(main).toHaveAttribute('aria-checked', 'true');
    // In the quiet hours no message reaches the host, so no room waits. Off, the test passes at night too.
    const quiet = host.locator('#c-al-quiet button');
    await quiet.click();
    await expect(quiet).toHaveAttribute('aria-checked', 'false');
    await host.goto('/');
    await profile(guest, 'Patient Guest', true);
    for (const page of [host, guest]) { await openPlay(page); await clickTile(page, '#oc-friend'); await expect(page.locator('#m-online')).toBeVisible(); }
    await host.locator('#ol-create').click();
    await expect(host.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    const code = (await host.locator('#os-code').textContent())!;
    await expect.poll(() => host.evaluate(() => localStorage.getItem('bv.pushRoom.v1') ?? '')).toContain(code);
    await host.close({ runBeforeUnload: true });
    await guest.locator('#ol-tab-join').click(); await guest.locator('#ol-code').fill(code);
    await guest.locator('#ol-join').click();
    await expect(guest.locator('#os-title')).toHaveText('Waiting for the host');
    const back = await a.newPage();
    await back.goto('/');
    await expect(back.locator('#os-start')).toBeVisible({ timeout: 30_000 });
    await expect(guest.locator('#os-title')).not.toHaveText('Waiting for the host');
  } finally { await Promise.all([a.close(), b.close()]); }
});

test('3162 a short Bonus Run signed in pays gold and counts the quests on the server', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    // The profile id comes from `Math.random`; with a fixed one the quest board is the same in every run.
    await context.addInitScript(() => { let n = 3162; Math.random = () => (n = (n * 48_271) % 2_147_483_647) / 2_147_483_647; });
    const page = await context.newPage(), go = page.locator('#br-go'), card = page.locator('#m-bonus-run');
    await profile(page, 'Run Player', true);
    await account(page);
    await confirmLink(page, await requestLink(page, 'run-player@example.test'));
    await closeProfile(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.economy.v1') ?? '')).toContain('revision');
    const accountId = (await (await page.request.get(origin + '/api/account')).json() as { accountId: string }).accountId;
    const profileId = (await page.evaluate(() => localStorage.getItem('bv.activeProfile')))!;
    const gold = async () => (await guestStore.ledger.profileEconomy(accountId, profileId)).gold;
    const goldBefore = await gold();
    await page.goto('/#/play/bonus-run');
    // The game wires itself after the load event, so `goto` alone does not mean that the match port is there.
    await page.waitForFunction(() => 'accountMatchTest' in window);

    /** Starts the due match of the run on the screen and plays it to its end with inputs the server simulates again. */
    const play = async (winner: 0 | 1) => {
      await harness(page, h => h.takeClock());
      const issued = page.waitForResponse(r => r.url().endsWith('/api/account/matches/tickets') && r.request().method() === 'POST');
      const marked = page.waitForResponse(r => /\/api\/account\/matches\/tickets\/[^/]+\/start$/.test(r.url()) && r.request().method() === 'POST');
      await go.click();
      const ticket = await (await issued).json() as MatchTicket;
      const { seed } = await (await marked).json() as MatchStartReply;
      await expect.poll(() => harness(page, h => h.careerReady())).toBe(true);
      const log = winner === 0 ? winningLog(seed, ticket.rules, ticket.initialFrame) : driveLog(seed, ticket.rules, [null, null], undefined, ticket.initialFrame);
      expect(replayToFinish(log).winner).toBe(winner);
      matchOffset += Math.ceil(log.frames.length / tickHz(ticket.rules) * 1000) + 1_000;   // the match was accelerated
      const settled = page.waitForResponse(r => /\/api\/account\/matches\/tickets\/[^/]+\/result$/.test(r.url()));
      await page.evaluate(frames => (window as unknown as { accountMatchTest: Harness }).accountMatchTest.playCareer(frames), log.frames);
      await harness(page, h => h.showResult());
      expect(await (await settled).json()).toMatchObject({ status: 'accepted', result: { winner } });
    };

    await play(0);   // the start screen leads straight to the first match
    await expect(card).toHaveAttribute('data-view', 'cards', { timeout: 20_000 });
    const goldAfterWin = await gold();
    expect(goldAfterWin).toBeGreaterThan(goldBefore);
    await page.locator('.br-card:not([data-bonus="start"],[data-bonus="second"])').first().click();
    await go.click();
    await expect(card).toHaveAttribute('data-view', 'due');
    await play(1);
    await expect(card).toHaveAttribute('data-view', 'result', { timeout: 20_000 });

    // The result promises the gold of the whole run; the server holds exactly that.
    const shown = Number(/\d+/.exec((await page.locator('#m-bonus-run .br-pay .gold').textContent())!)![0]);
    await expect.poll(async () => await gold() - goldBefore, { timeout: 20_000 }).toBe(shown);
    expect((await guestStore.ledger.entries(accountId)).filter(e => e.source === 'match')).toHaveLength(2);
    const quests = (await guestStore.quests.state(accountId, profileId))!;
    expect(quests.settlementSequence).toBe(2);
    expect([...quests.daily.quests, ...quests.weekly.quests].filter(q => q.progress > 0), 'quests the run counted for').not.toEqual([]);
  } finally { await context.close(); }
});

for (const server of ['that knows it', 'from before it'] as const) test(`3327 a 2v2 match from the right side of the court against a server ${server}`, async ({ browser }) => {
  test.setTimeout(120_000);
  const knows = server === 'that knows it', context = await browser.newContext({ locale: 'en-US' });
  try {
    await context.addInitScript(() => { let n = 3327; Math.random = () => (n = (n * 48_271) % 2_147_483_647) / 2_147_483_647; });
    const page = await context.newPage(), rewards = page.locator('#gameover .awards > *');
    // An earlier server drops the line-up it does not know from the rules.
    if (!knows) await page.route('**/api/account/matches/tickets', async route => {
      const response = await route.fetch(), body = await response.json() as { rules: { team?: unknown } };
      delete body.rules.team;
      await route.fulfill({ response, json: body });
    });
    await profile(page, 'Team Player', true);
    await account(page);
    await confirmLink(page, await requestLink(page, 'team-player@example.test'));
    await closeProfile(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.economy.v1') ?? '')).toContain('revision');
    const accountId = (await (await page.request.get(origin + '/api/account')).json() as { accountId: string }).accountId;
    const profileId = (await page.evaluate(() => localStorage.getItem('bv.activeProfile')))!;
    const economy = () => guestStore.ledger.profileEconomy(accountId, profileId);
    const before = await economy();
    await page.goto('/#/play/2v2');
    await page.waitForFunction(() => 'accountMatchTest' in window);
    // The player moves to the place at the right wall; bots take the other three.
    await page.locator('[data-place="1"]').click();
    await page.locator('#tm-opts .chip', { hasText: 'Team Player' }).click();
    await expect(page.locator('[data-place="1"]')).toHaveClass(/\bme\b/);
    await expect(page.locator('#m-team')).not.toContainText('No gold');
    await harness(page, h => h.takeClock());
    const issued = page.waitForResponse(r => r.url().endsWith('/api/account/matches/tickets') && r.request().method() === 'POST');
    const marked = knows ? page.waitForResponse(r => /\/tickets\/[^/]+\/start$/.test(r.url()) && r.request().method() === 'POST') : null;
    await page.locator('#tm-go').click();
    const ticket = await (await issued).json() as MatchTicket;
    if (!marked) {
      await expect(page.locator('.toast-item', { hasText: 'Match not verified: no reward' })).toHaveCount(1);
      await harness(page, h => h.showResult());
      await expect(page.locator('#m-team')).toBeHidden();
      return;
    }
    expect(ticket.rules).toMatchObject({ mode: 'bot', team: { bots: [true, false, true, true], own: 1 } });
    const { seed } = await (await marked).json() as MatchStartReply;
    await expect.poll(() => harness(page, h => h.careerReady())).toBe(true);
    installMoves(MOVES); installTeam(TEAM);
    const hand = seededRng(5), idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
    const frames = Array.from({ length: 40_000 }, (): PlaceFrames => { const jumpPressed = hand.next() < .08; return [idle, { ...idle, axis: Math.round((hand.next() * 2 - 1) * 8) / 8, jump: jumpPressed, jumpPressed }, idle, idle]; });
    const played = resimulate({ seed, initialFrame: ticket.initialFrame, rules: ticket.rules, frames }), log = frames.slice(0, played.ticks);
    matchOffset += Math.ceil(log.length / tickHz(ticket.rules) * 1000) + 1_000;   // the match was accelerated
    const settled = page.waitForResponse(r => /\/tickets\/[^/]+\/result$/.test(r.url()));
    await page.evaluate(all => (window as unknown as { accountMatchTest: Harness }).accountMatchTest.playCareer(all), log);
    await harness(page, h => h.showResult());
    expect(await (await settled).json()).toMatchObject({ status: 'accepted', result: { winner: played.finish!.winner, places: played.state.stats.places } });

    // The result shows one reward, and the server booked exactly that, once.
    await expect(rewards).toHaveCount(1);
    const number = async (selector: string) => Number(/\d+/.exec((await rewards.locator(selector).first().textContent())!)![0]);
    const shown = { xp: await number('.awtotals .plus:not(.gold)'), gold: await number('.awtotals .gold') };
    await expect.poll(async () => { const now = await economy(); return { xp: now.xp - before.xp, gold: now.gold - before.gold }; }, { timeout: 20_000 }).toEqual(shown);
    expect((await guestStore.ledger.entries(accountId)).filter(e => e.source === 'match')).toHaveLength(1);
    const { counters } = (await guestStore.achievements.progress(accountId, profileId)).progress!, { places } = played.state.stats;
    expect(counters).toMatchObject({ games: 1, wins: played.finish!.winner === 1 ? 1 : 0, points: played.state.setScores[0]![1], touches: places!.touches[1], smashes: places!.smashes[1] });
    // The quests stand on the device where they stand on the server.
    const board = (s: { daily: { quests: readonly { typeId: string; progress: number }[] }; weekly: { quests: readonly { typeId: string; progress: number }[] } }) => [...s.daily.quests, ...s.weekly.quests].map(q => [q.typeId, q.progress]);
    const quests = board((await guestStore.quests.state(accountId, profileId))!);
    expect(quests.some(([, progress]) => Number(progress) > 0)).toBe(true);
    const local = await page.evaluate(id => Object.keys(localStorage).filter(k => k.includes(id)).flatMap(k => { try { const v = JSON.parse(localStorage.getItem(k)!) as { quests?: unknown }; return v?.quests ? [v.quests] : []; } catch { return []; } }), profileId);
    expect(board(local[0] as Parameters<typeof board>[0])).toEqual(quests);
  } finally { await context.close(); }
});

test('3211 a tap on each reminder opens its screen', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  try {
    const page = await context.newPage();
    await profile(page, 'Reminded Player', true);
    await account(page);
    await confirmLink(page, await requestLink(page, 'reminded@example.test'));
    await closeProfile(page);
    const tap = async (to: string) => { await page.goto('about:blank'); await page.goto(`/#push=${to}`); };
    await tap('goals');
    await expect(page.locator('#m-quests-screen')).toBeVisible();
    await tap('news');
    await expect(page.locator('#m-news')).toBeVisible();
    await tap('season');
    await expect(page.locator('#m-inventory')).toBeVisible();
    // A holiday or a quarter stands under Seasons, a theme week has its own tab; the plain start of the wardrobe is "featured".
    await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', /^season/);
    await tap('playtest');
    await expect(page.locator('#play-tab-playtest')).toHaveAttribute('aria-selected', 'true');
  } finally {
    await context.close();
  }
});
