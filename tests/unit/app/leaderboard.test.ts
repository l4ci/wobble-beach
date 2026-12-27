import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEADERBOARD_RELOAD_MS, createLeaderboard } from '../../../src/app/leaderboard';
import type { AccountSession } from '../../../src/ui/contracts/account';
import type { LeaderboardScreenState } from '../../../src/ui/contracts/leaderboard';
import { LEADERBOARD_CACHE_MS } from '../../../packages/server/src/leaderboard';
import type { LeaderboardReply, LeaderboardRow } from '@wobble/shared/protocol';
import { memoryAccount, replyOf } from './memory-account';

const session: AccountSession = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
const row = (rank: number, name: string, extra: Partial<LeaderboardRow> = {}): LeaderboardRow =>
  ({ rank, name, country: 'DE', rating: 1600 - rank, games: 30, provisional: false, you: false, ...extra });
const top = [row(1, 'Ada'), row(2, 'Bo', { you: true }), row(3, 'Cy', { provisional: true })];
type Reply = { status: number; body?: unknown } | 'throw';

/** An in-memory account adapter that answers `GET /leaderboard` with the given replies in order (the last one repeats); `api: false` is no account API. */
function rig(opts: { signedIn?: boolean; device?: string | null; api?: false; replies?: Reply[]; country?: string } = {}) {
  const st = { session: opts.signedIn === false ? null : session, device: opts.device === undefined ? 'device' : opts.device, pageHidden: false, clock: 0, online: true };
  const visibility: Array<() => void> = [];
  const replies = opts.replies ?? [{ status: 200, body: { top, me: { state: 'listed', row: top[1] }, asOf: 1000, activeDays: 30, regional: [] } }];
  const { api, requests } = memoryAccount(() => {
    const r = replies[Math.min(requests.length - 1, replies.length - 1)];
    return r === 'throw' ? replyOf(0) : replyOf(r.status, r.body ?? {});
  }, () => !!st.session && !!st.device);
  let changes = 0;
  const svc = createLeaderboard({
    api: opts.api === false ? null : api, changed: () => { changes++; }, lastMode: () => null, country: () => opts.country ?? 'DE',
    now: () => st.clock, online: () => st.online,
    pageHidden: () => st.pageHidden, onVisibilityChange: fn => { visibility.push(fn); },
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => { clearInterval(id); },
  });
  svc.connect(st.session);
  const setPageHidden = (hidden: boolean): void => { st.pageHidden = hidden; for (const fn of visibility) fn(); };
  return { svc, st, requests, changes: () => changes, setPageHidden };
}
const ok = (body: LeaderboardReply): Reply[] => [{ status: 200, body }];
const guestBoard: LeaderboardReply = { top: [row(1, 'Ada'), row(2, 'Bo')], me: { state: 'guest' }, asOf: 1000, activeDays: 30, regional: [] };

describe('leaderboard service (#1334)', () => {
  it('a broken look costs only itself: the board stays, that place has no look (#2936)', async () => {
    const look = { skin: 'bumps', parts: [], color: 'Orange' };
    const r = rig({ signedIn: false, replies: [{ status: 200, body: { ...guestBoard, top: [{ ...row(1, 'Ada'), look: { skin: '<b>' } }, { ...row(2, 'Bo'), look }] } }] });
    await r.svc.refresh();
    expect(r.svc.view().reply?.top).toEqual([row(1, 'Ada'), { ...row(2, 'Bo'), look }]);
  });
  it('is off without an account API and requests nothing', async () => {
    const r = rig({ api: false });
    await r.svc.refresh();
    expect(r.requests).toEqual([]);
    expect(r.svc.view()).toEqual({ status: 'off', reply: null });
  });
  it('#2322 a guest reads the public board without credentials, with the country of the local profile', async () => {
    const r = rig({ signedIn: false, replies: ok(guestBoard) });
    await r.svc.refresh();
    expect(r.requests).toEqual([{ method: 'GET', path: '/leaderboard?country=DE', body: null, auth: 'public' }]);
    expect(r.svc.view()).toEqual({ status: 'ready', reply: guestBoard });
  });
  it('#2322 a guest without a flag reads with XX (Global only)', async () => {
    const r = rig({ signedIn: false, country: 'XX', replies: ok(guestBoard) });
    await r.svc.refresh();
    expect(r.requests.map(q => q.path)).toEqual(['/leaderboard?country=XX']);
  });
  it('#2322 without a device token it reads the public board', async () => {
    const r = rig({ device: null, replies: ok(guestBoard) });
    await r.svc.refresh();
    expect(r.requests.map(q => q.auth)).toEqual(['public']);
    expect(r.svc.view().status).toBe('ready');
  });
  it('reads GET /leaderboard', async () => {
    const r = rig();
    await r.svc.refresh();
    expect(r.requests).toEqual([{ method: 'GET', path: '/leaderboard', body: null }]);
  });
  it('is loading while the first read is in flight, then ready', async () => {
    const r = rig();
    const p = r.svc.refresh();
    expect(r.svc.view().status).toBe('loading');
    await p;
    expect(r.svc.view().status).toBe('ready');
    expect(r.changes()).toBeGreaterThan(0);
  });
  it('listed inside the top', async () => {
    const r = rig();
    await r.svc.refresh();
    expect(r.svc.view().status).toBe('ready');
    expect(r.svc.view().reply?.me).toEqual({ state: 'listed', row: top[1] });
    expect(r.svc.view().reply?.top).toHaveLength(3);
  });
  it('listed outside the top (rank 140)', async () => {
    const me = row(140, 'Zed', { you: true });
    const r = rig({ replies: ok({ top, me: { state: 'listed', row: me }, asOf: 1, activeDays: 30, regional: [] }) });
    await r.svc.refresh();
    expect(r.svc.view()).toMatchObject({ status: 'ready', reply: { me: { state: 'listed', row: { rank: 140 } } } });
  });
  it('hidden', async () => {
    const r = rig({ replies: ok({ top, me: { state: 'hidden', rating: 1234, games: 12, provisional: false }, asOf: 1, activeDays: 30, regional: [] }) });
    await r.svc.refresh();
    expect(r.svc.view()).toMatchObject({ status: 'ready', reply: { me: { state: 'hidden', rating: 1234 } } });
  });
  it('no-entry', async () => {
    const r = rig({ replies: ok({ top, me: { state: 'no-entry', rating: 1100, games: 3, provisional: true }, asOf: 1, activeDays: 30, regional: [] }) });
    await r.svc.refresh();
    expect(r.svc.view()).toMatchObject({ status: 'ready', reply: { me: { state: 'no-entry', rating: 1100 } } });
  });
  it('unrated', async () => {
    const r = rig({ replies: ok({ top, me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [] }) });
    await r.svc.refresh();
    expect(r.svc.view()).toMatchObject({ status: 'ready', reply: { me: { state: 'unrated' } } });
  });
  it('empty board', async () => {
    const r = rig({ replies: ok({ top: [], me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [] }) });
    await r.svc.refresh();
    expect(r.svc.view()).toMatchObject({ status: 'ready', reply: { top: [] } });
  });
  it('#2322 a refused session (401) reads the public board instead', async () => {
    const r = rig({ replies: [{ status: 401 }, { status: 200, body: guestBoard }] });
    await r.svc.refresh();
    expect(r.requests.map(q => q.auth ?? 'account')).toEqual(['account', 'public']);
    expect(r.svc.view()).toEqual({ status: 'ready', reply: guestBoard });
  });
  it('410 shows error', async () => {
    const r = rig({ replies: [{ status: 410 }] });
    await r.svc.refresh();
    expect(r.svc.view().status).toBe('error');
  });
  it('500 shows error', async () => {
    const r = rig({ replies: [{ status: 500 }] });
    await r.svc.refresh();
    expect(r.svc.view().status).toBe('error');
  });
  it('503 (cloud not ready, database timeout) shows error', async () => {
    const r = rig({ replies: [{ status: 503 }] });
    await r.svc.refresh();
    expect(r.svc.view()).toEqual({ status: 'error', reply: null });
  });
  it('a network failure shows error', async () => {
    const r = rig({ replies: ['throw'] });
    await r.svc.refresh();
    expect(r.svc.view().status).toBe('error');
  });
  // Each malformed reply breaks exactly one part; the rest is a valid reply.
  const valid = { top, me: { state: 'listed', row: top[1] }, asOf: 1000, activeDays: 30, regional: [] };
  const { rating: _rating, ...rowWithoutRating } = top[0];
  const { asOf: _asOf, ...withoutAsOf } = valid;
  it.each([
    ['an unknown me.state', { ...valid, me: { state: 'banned' } }],
    ['a row missing a field', { ...valid, top: [rowWithoutRating, ...top.slice(1)] }],
    ['a row with an unknown country', { ...valid, top: [{ ...top[0], country: 'ZZ' }, ...top.slice(1)] }],
    ['a missing asOf', withoutAsOf],
    ['a fractional asOf', { ...valid, asOf: 1000.5 }],
    ['a fractional rating in a row', { ...valid, top: [{ ...top[0], rating: 1599.5 }, ...top.slice(1)] }],
    ['a row with no games', { ...valid, top: [{ ...top[0], games: 0 }, ...top.slice(1)] }],
    ['a hidden line with no games', { ...valid, me: { state: 'hidden', rating: 1200, games: 0, provisional: true } }],
    ['a no-entry line with a fractional rating', { ...valid, me: { state: 'no-entry', rating: 1200.5, games: 3, provisional: true } }],
  ])('%s shows error', async (_name, body) => {
    const r = rig({ replies: [{ status: 200, body }] });
    await r.svc.refresh();
    expect(r.svc.view()).toEqual({ status: 'error', reply: null });
  });
  it('accepts a rating above 100000 (integer Elo has no upper bound)', async () => {
    const r = rig({ replies: [{ status: 200, body: { ...valid, top: [{ ...top[0], rating: 100_001 }, ...top.slice(1)] } }] });
    await r.svc.refresh();
    expect(r.svc.view().status).toBe('ready');
  });
  it('accepts tied ranks and keeps them as the server sent them', async () => {
    const tied = [row(1, 'Ada'), row(2, 'Bo'), row(2, 'Cy'), row(4, 'Di')];
    const r = rig({ replies: ok({ top: tied, me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [] }) });
    await r.svc.refresh();
    expect(r.svc.view().status).toBe('ready');
    expect(r.svc.view().reply?.top.map(x => x.rank)).toEqual([1, 2, 2, 4]);
  });
  it('drops a stale reply after an identity change', async () => {
    const r = rig();
    const p = r.svc.refresh();
    r.st.session = null; r.svc.connect(null);
    await p;
    expect(r.svc.view()).toEqual({ status: 'loading', reply: null });
  });
  it('connect resets the last reply', async () => {
    const r = rig();
    await r.svc.refresh();
    r.svc.connect({ ...session, accountId: 'a-2' });
    expect(r.svc.view().reply).toBeNull();
  });
});

describe('leaderboard background reload (#1414)', () => {
  const board = (name: string): LeaderboardReply => ({ top: [row(1, name)], me: { state: 'unrated' }, asOf: 1000, activeDays: 30, regional: [] });
  it('keeps the shown board while a background reload is in flight, then shows the new one (AC-1)', async () => {
    const r = rig({ replies: [...ok(board('Ada')), ...ok(board('Bo'))] });
    await r.svc.refresh();
    const pending = r.svc.refresh({ background: true });
    expect(r.svc.view()).toEqual({ status: 'ready', reply: board('Ada') });
    await pending;
    expect(r.requests).toHaveLength(2);
    expect(r.svc.view()).toEqual({ status: 'ready', reply: board('Bo') });
  });
  it.each<[string, Reply]>([['500', { status: 500 }], ['network failure', 'throw']])(
    'a failed background reload (%s) keeps the last good board and no error state (AC-3)', async (_, fail) => {
      const r = rig({ replies: [...ok(board('Ada')), fail] });
      await r.svc.refresh();
      await r.svc.refresh({ background: true });
      expect(r.svc.view()).toEqual({ status: 'ready', reply: board('Ada') });
    });
  it('a failed background reload without a board shows the error state', async () => {
    const r = rig({ replies: [{ status: 500 }] });
    await r.svc.refresh({ background: true });
    expect(r.svc.view()).toEqual({ status: 'error', reply: null });
  });
  it('a sign-out during a read does not block later background reloads', async () => {
    const r = rig();
    const first = r.svc.refresh();
    r.st.session = null;
    await r.svc.refresh();
    await first;
    r.st.session = session;
    await r.svc.refresh({ background: true });
    // The signed-out read in between is the public one (#2322).
    expect(r.requests.map(q => q.auth ?? 'account')).toEqual(['account', 'public', 'account']);
    expect(r.svc.view().status).toBe('ready');
  });
  it('a background reload does not start while a read is in flight', async () => {
    const r = rig();
    const first = r.svc.refresh();
    await r.svc.refresh({ background: true });
    await first;
    expect(r.requests).toHaveLength(1);
    expect(r.svc.view().status).toBe('ready');
  });
});

describe('verified result on an open board (#1470)', () => {
  /**
   * Worst case: the server ranks just before the ticket closes and serves that ranking for `LEADERBOARD_CACHE_MS`; the open
   * screen reloads just before the ranking expires and next after `LEADERBOARD_RELOAD_MS`. M02 promises the result within one minute.
   */
  it('server cache plus client reload is at most 60 s (AC-1, AC-2)', () => {
    expect(LEADERBOARD_CACHE_MS + LEADERBOARD_RELOAD_MS).toBeLessThanOrEqual(60_000);
  });
});

describe('leaderboard reload of the open screen (#1414, #1438)', () => {
  afterEach(() => { vi.useRealTimers(); });
  /** A rig with fake timers and an open screen whose state the test sets. */
  function opened(opts: Parameters<typeof rig>[0] = {}) {
    vi.useFakeTimers();
    const r = rig(opts);
    const screen = { state: 'shown' as LeaderboardScreenState };
    r.svc.open(() => screen.state);
    return { ...r, screen, reads: () => r.requests.length, tick: (ms: number) => vi.advanceTimersByTimeAsync(ms) };
  }
  it('open reads the board, then reloads it in the background every 30 s while shown (AC-1)', async () => {
    const r = opened();
    expect(LEADERBOARD_RELOAD_MS).toBe(30_000);
    await r.tick(0);
    expect(r.reads()).toBe(1);
    await r.tick(LEADERBOARD_RELOAD_MS - 1);
    expect(r.reads()).toBe(1);
    await r.tick(1);
    expect(r.reads()).toBe(2);
    expect(r.svc.view().status).toBe('ready');
    await r.tick(LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(3);
  });
  it('close stops the reload (AC-2)', async () => {
    const r = opened();
    r.svc.close();
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(1);
  });
  it('a screen closed without close() stops the reload at the next tick, also when it shows again (AC-2)', async () => {
    const r = opened();
    r.screen.state = 'closed';
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    r.screen.state = 'shown';
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(1);
  });
  it('runs no reload while the page is hidden and reloads once when it shows again (AC-2)', async () => {
    const r = opened();
    r.setPageHidden(true);
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(1);
    r.setPageHidden(false);
    await r.tick(0);
    expect(r.reads()).toBe(2);
    await r.tick(LEADERBOARD_RELOAD_MS - 1);
    expect(r.reads()).toBe(2);
    await r.tick(1);
    expect(r.reads()).toBe(3);
  });
  it('a page that shows again with the screen closed reloads nothing (AC-2)', async () => {
    const r = opened();
    r.svc.close();
    r.setPageHidden(true);
    r.setPageHidden(false);
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(1);
  });
  it('skips the reload while the menu covers the screen and goes on when it shows again (AC-2)', async () => {
    const r = opened();
    r.screen.state = 'covered';
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(1);
    r.screen.state = 'shown';
    await r.tick(LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(2);
  });
  it('without an account API open reads nothing and starts no reload', async () => {
    const r = opened({ api: false });
    await r.tick(3 * LEADERBOARD_RELOAD_MS);
    expect(r.reads()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('1699 S2 regional board selection', () => {
  const region = (scope: 'continent' | 'country', name: string) =>
    ({ scope, region: scope === 'continent' ? 'EU' : 'DE', top: [row(1, name)], me: { state: 'unrated' as const } });
  const withBoards = (...regional: ReturnType<typeof region>[]): LeaderboardReply => ({ top, me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional });

  it('starts on Global and selects a regional board the reply carries', async () => {
    const r = rig({ replies: ok(withBoards(region('continent', 'Eu'), region('country', 'De'))) });
    await r.svc.refresh();
    expect(r.svc.scope()).toBe('global');
    const before = r.changes();
    r.svc.select('country');
    expect(r.svc.scope()).toBe('country');
    expect(r.changes()).toBe(before + 1);
    r.svc.select('continent');
    expect(r.svc.scope()).toBe('continent');
  });

  it('AC-10 a selected board missing from the next reply shows Global without an error, and stays Global when it returns', async () => {
    const r = rig({ replies: [...ok(withBoards(region('continent', 'Eu'), region('country', 'De'))), ...ok(withBoards(region('continent', 'Eu'))), ...ok(withBoards(region('continent', 'Eu'), region('country', 'De')))] });
    await r.svc.refresh();
    r.svc.select('country');
    await r.svc.refresh({ background: true });
    expect(r.svc.view().status).toBe('ready');
    expect(r.svc.scope()).toBe('global');
    await r.svc.refresh({ background: true });
    expect(r.svc.scope()).toBe('global');
  });

  it('selects Global for a scope the reply does not carry, and resets to Global on an identity change', async () => {
    const r = rig({ replies: ok(withBoards(region('continent', 'Eu'))) });
    await r.svc.refresh();
    r.svc.select('country');
    expect(r.svc.scope()).toBe('global');
    r.svc.select('continent');
    r.svc.connect(session);
    await r.svc.refresh();
    expect(r.svc.scope()).toBe('global');
  });
});

describe('the Play menu place (#2588 AC-9)', () => {
  const settle = async (): Promise<void> => { await new Promise(r => setTimeout(r, 0)); };
  const visit = async (r: ReturnType<typeof rig>): Promise<void> => { r.svc.refreshPlace(); await settle(); };
  const place = (r: ReturnType<typeof rig>) => { const me = r.svc.view().reply?.me; return me?.state === 'listed' ? me.row.rank : null; };

  it('the first visit reads once', async () => {
    const r = rig();
    await visit(r);
    expect(r.requests).toHaveLength(1);
    expect(place(r)).toBe(2);
  });
  it('a second visit inside 30 s uses the reply it has', async () => {
    const r = rig();
    await visit(r);
    r.st.clock = 29_999;
    await visit(r);
    expect(r.requests).toHaveLength(1);
  });
  it('a visit after 30 s reads again', async () => {
    const r = rig();
    await visit(r);
    r.st.clock = 30_000;
    await visit(r);
    expect(r.requests).toHaveLength(2);
  });
  it('never reads for a guest, without an account service, or while offline', async () => {
    const guest = rig({ signedIn: false });
    await visit(guest);
    const noDevice = rig({ device: null });
    await visit(noDevice);
    const none = rig({ api: false });
    await visit(none);
    const off = rig();
    off.st.online = false;
    await visit(off);
    expect([guest, noDevice, none, off].map(x => x.requests.length)).toEqual([0, 0, 0, 0]);
  });
  it('a return from a ranked match reads once even inside the window', async () => {
    const r = rig();
    await visit(r);
    r.st.clock = 5_000;
    r.svc.rankedEnded();
    await visit(r);
    expect(r.requests).toHaveLength(2);
    r.st.clock = 6_000;
    await visit(r);
    expect(r.requests).toHaveLength(2);
  });
  it('a ranked match that ends while a read is in flight is read after it, not lost', async () => {
    const r = rig();
    r.svc.refreshPlace();
    r.svc.rankedEnded();
    r.svc.refreshPlace();
    await settle();
    expect(r.requests).toHaveLength(1);
    await visit(r);
    expect(r.requests).toHaveLength(2);
  });
  it('a failed read keeps the place and does not retry inside the window', async () => {
    const r = rig({ replies: [{ status: 200, body: { top, me: { state: 'listed', row: top[1] }, asOf: 1000, activeDays: 30, regional: [] } }, { status: 500 }] });
    await visit(r);
    r.st.clock = 30_000;
    await visit(r);
    expect(r.requests.length).toBeGreaterThanOrEqual(2);
    const sent = r.requests.length;
    expect(place(r)).toBe(2);
    r.st.clock = 40_000;
    await visit(r);
    expect(r.requests).toHaveLength(sent);
    expect(place(r)).toBe(2);
  });
  it('the change callback fires when the reply arrives, so the tile can render again', async () => {
    const r = rig();
    const before = r.changes();
    await visit(r);
    expect(r.changes()).toBeGreaterThan(before);
  });
  it('an identity change starts a new window', async () => {
    const r = rig();
    await visit(r);
    r.svc.connect(session);
    r.st.clock = 1_000;
    await visit(r);
    expect(r.requests).toHaveLength(2);
  });
});
