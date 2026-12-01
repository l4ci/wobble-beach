import { afterEach, describe, expect, it } from 'vitest';
import { LEADERBOARD_TOP, RATING_PROVISIONAL_GAMES, ROUTES, isLeaderboardReply, type LeaderboardReply } from '@wobble/shared';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import type { MemoryRatings, RatingBooker } from '../src/rating';
import type { StoredTicket } from '../src/match-store';
import { loadLeaderboardConfig } from '../src/config';
import { accountHarness } from './account-saves-contract';
import { authDeps, login } from './match-http';
import { leaderboardContract } from './leaderboard-contract';
import { boardReply } from '../src/leaderboard';

leaderboardContract('memory', () => accountHarness(memoryStore(), memoryAuthStore()), async (f, accountId, rating, games, at = f.proof.now()) => {
  (f.store.ratings as typeof f.store.ratings & MemoryRatings).seed(accountId, { rating, games }, at);
}, async (f, accountId, at) => {
  (f.store.ratings as typeof f.store.ratings & RatingBooker).hold({ id: `held-${accountId}`, accountId, opponentAccountId: accountId } as StoredTicket, at);
});

describe('1699 LEADERBOARD_ACTIVE_DAYS', () => {
  it('defaults to 30, takes a positive integer and refuses anything else', () => {
    expect(loadLeaderboardConfig({})).toEqual({ activeDays: 30 });
    expect(loadLeaderboardConfig({ LEADERBOARD_ACTIVE_DAYS: '' })).toEqual({ activeDays: 30 });
    expect(loadLeaderboardConfig({ LEADERBOARD_ACTIVE_DAYS: '7' })).toEqual({ activeDays: 7 });
    for (const bad of ['0', '-1', '1.5', 'x', '1e3']) expect(() => loadLeaderboardConfig({ LEADERBOARD_ACTIVE_DAYS: bad }), bad).toThrow('LEADERBOARD_ACTIVE_DAYS');
  });
});

describe('1333 GET /leaderboard', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  it('AC-2 answers a signed-in caller with no e-mail, account id or profile id anywhere; no-store; guests get 401', async () => {
    const store = memoryStore(), auth = authDeps(memoryAuthStore());
    const app = await buildApp({ store, ...auth.deps } as AppDeps);
    closers.push(() => app.close());
    const seeded = store.ratings as typeof store.ratings & MemoryRatings;
    const idOf = async (headers: Record<string, string>) => (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers })).json<{ accountId: string }>().accountId;
    const players = [['alice', 1200, 'prof-alice'], ['bob', 1100, 'prof-bob'], ['carol', 1000, 'prof-carol']] as const;
    const accounts = [];
    for (const [name, rating, profileId] of players) {
      const a = await login(app, store, auth.token, name), id = await idOf(a.headers);
      seeded.seed(id, { rating, games: 3 }, Date.now());
      const put = await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId, name: `Board ${name}`, country: 'NL', chosen: false } });
      expect(put.statusCode).toBe(200);
      accounts.push({ ...a, id, name, profileId });
    }
    const res = await app.inject({ method: 'GET', url: ROUTES.leaderboard.path, headers: accounts[1]!.headers });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect((await app.inject({url:ROUTES.accountSession.path,headers:accounts[1]!.headers})).json().tag).toEqual(expect.any(Number));
    expect(res.body).not.toMatch(/"tag"|"number"/);
    const body = res.json();
    expect(isLeaderboardReply(body)).toBe(true);
    expect(body.top.map((r: { name: string }) => r.name)).toEqual(['Board alice', 'Board bob', 'Board carol']);
    expect(body.me).toEqual({ state: 'listed', row: { rank: 2, name: 'Board bob', country: 'NL', rating: 1100, games: 3, provisional: true, you: true } });
    expect(Object.keys(body)).toEqual(['top', 'me', 'asOf', 'activeDays']);
    expect(Object.keys(body.top[0])).toEqual(['rank', 'name', 'country', 'rating', 'games', 'provisional', 'you']);
    for (const a of accounts) for (const secret of [`${a.name}@example.com`, a.id, a.profileId]) expect(res.body, secret).not.toContain(secret);
    expect(res.body).not.toMatch(/@/);

    const guest = await app.inject({ method: 'GET', url: ROUTES.leaderboard.path });
    expect(guest.statusCode).toBe(401);
    expect(guest.json()).toEqual({ error: expect.any(String) });
    expect(guest.headers['cache-control']).toBe('no-store');
  });
});

describe('1411 GET /leaderboard reads the ranked board from a cache of at most 30 s', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  /** An app on a clock the test moves, with `n` signed-in accounts, each rated and published as `Board <name>`. */
  async function board(names: readonly string[]) {
    let now = 1_000_000;
    const store = memoryStore(), auth = authDeps(memoryAuthStore(), () => now);
    const app = await buildApp({ store, ...auth.deps } as AppDeps);
    closers.push(() => app.close());
    const seeded = store.ratings as typeof store.ratings & MemoryRatings;
    const seats = new Map<string, { headers: Record<string, string>; id: string }>();
    for (const [i, name] of names.entries()) {
      const a = await login(app, store, auth.token, name);
      const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
      seeded.seed(id, { rating: 1500 - 100 * i, games: 12 }, now);
      const put = await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Board ${name}`, country: 'NL', chosen: false } });
      expect(put.statusCode).toBe(200);
      seats.set(name, { headers: a.headers, id });
    }
    const seat = (name: string) => seats.get(name)!;
    const read = async (name: string) => {
      const res = await app.inject({ method: 'GET', url: ROUTES.leaderboard.path, headers: seat(name).headers });
      expect(res.statusCode).toBe(200);
      return res.json<LeaderboardReply>();
    };
    const hide = async (name: string, hidden: boolean) =>
      expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryHidden.path, headers: seat(name).headers, payload: { hidden } })).statusCode).toBe(200);
    return { store, seeded, seat, read, hide, advance: (ms: number) => { now += ms; }, now: () => now };
  }
  const ranks = (b: LeaderboardReply) => b.top.map(r => [r.rank, r.name, r.rating]);

  it('AC-1 AC-2 serves repeated reads inside 30 s from one ranking; a settled rating shows once the window has passed', async () => {
    const b = await board(['ann', 'ben']);
    const before = await b.read('ann');
    expect(ranks(before)).toEqual([[1, 'Board ann', 1500], [2, 'Board ben', 1400]]);
    b.seeded.seed(b.seat('ben').id, { rating: 1600, games: 13 }, b.now());
    b.advance(29_999);
    const cached = await b.read('ann');
    expect(ranks(cached)).toEqual(ranks(before));
    expect(cached.asOf).toBe(before.asOf);
    b.advance(1);
    const fresh = await b.read('ann');
    expect(ranks(fresh)).toEqual([[1, 'Board ben', 1600], [2, 'Board ann', 1500]]);
    expect(fresh.asOf).toBe(b.now());
  });

  it('AC-3 drops a hidden or deleted account from the cached board within the window', async () => {
    const b = await board(['ann', 'ben', 'cid']);
    expect((await b.read('ann')).top.map(r => r.name)).toEqual(['Board ann', 'Board ben', 'Board cid']);
    await b.hide('ben', true);
    await b.store.boardEntries.deleteAllForAccount(b.seat('cid').id);   // the purge step of an account deletion
    b.advance(30_000);
    expect((await b.read('ann')).top.map(r => r.name)).toEqual(['Board ann']);
  });

  it('builds `me` from the caller\'s own live state, never from another caller\'s read; an own hide shows at once', async () => {
    const b = await board(['ann', 'ben', 'cid']);
    expect((await b.read('ann')).me).toMatchObject({ state: 'listed', row: { rank: 1, name: 'Board ann', you: true } });
    const ben = await b.read('ben');
    expect(ben.me).toEqual({ state: 'listed', row: { rank: 2, name: 'Board ben', country: 'NL', rating: 1400, games: 12, provisional: false, you: true } });
    expect(ben.top.filter(r => r.you).map(r => r.name)).toEqual(['Board ben']);
    await b.hide('ben', true);
    const hidden = await b.read('ben');
    expect(hidden.me).toEqual({ state: 'hidden', rating: 1400, games: 12, provisional: false });
    expect(hidden.top.map(r => [r.rank, r.name])).toEqual([[1, 'Board ann'], [2, 'Board cid']]);
    await b.hide('ben', false);
    expect((await b.read('ben')).me).toMatchObject({ state: 'listed', row: { rank: 2, name: 'Board ben', you: true } });
  });
});

describe('1333 isLeaderboardReply', () => {
  const row = { rank: 1, name: 'Nina', country: 'DE', rating: 1000, games: 3, provisional: true, you: false };
  const reply = { top: [row], me: { state: 'unrated' }, asOf: 5, activeDays: 30 };

  it('accepts every caller state and an empty board', () => {
    for (const me of [{ state: 'listed', row: { ...row, you: true } }, { state: 'hidden', rating: 990, games: 2, provisional: true }, { state: 'no-entry', rating: 1010, games: 1, provisional: true }, { state: 'inactive', rating: 1010, games: 1, provisional: true, hidden: false }, { state: 'unrated' }])
      expect(isLeaderboardReply({ ...reply, me }), JSON.stringify(me)).toBe(true);
    expect(isLeaderboardReply({ top: [], me: { state: 'unrated' }, asOf: 0, activeDays: 30 })).toBe(true);
    expect(isLeaderboardReply({ ...reply, top: Array.from({ length: LEADERBOARD_TOP }, (_, i) => ({ ...row, rank: i + 1 })) })).toBe(true);
  });

  it('refuses rank, rating and games that are not finite integers, because the client renders them as markup', () => {
    for (const bad of [1.5, NaN, Infinity, -Infinity, '1', '<b>1</b>', null, undefined])
      for (const field of ['rank', 'rating', 'games'] as const) {
        expect(isLeaderboardReply({ ...reply, top: [{ ...row, [field]: bad }] }), `top ${field} ${String(bad)}`).toBe(false);
        expect(isLeaderboardReply({ ...reply, me: { state: 'listed', row: { ...row, [field]: bad } } }), `me.row ${field} ${String(bad)}`).toBe(false);
      }
    for (const bad of [1.5, NaN, Infinity, '1000'])
      for (const state of ['hidden', 'no-entry']) {
        expect(isLeaderboardReply({ ...reply, me: { state, rating: bad, games: 1, provisional: true } }), `${state} rating ${String(bad)}`).toBe(false);
        expect(isLeaderboardReply({ ...reply, me: { state, rating: 1000, games: bad, provisional: true } }), `${state} games ${String(bad)}`).toBe(false);
      }
  });

  it('refuses a rank below 1, an unknown flag, a bad name, an unknown state, more than 100 rows and a missing field', () => {
    for (const top of [[{ ...row, rank: 0 }], [{ ...row, country: 'ZZ' }], [{ ...row, name: '' }], [{ ...row, name: 'x'.repeat(19) }], [{ ...row, you: 'no' }], [{ ...row, provisional: 1 }],
      Array.from({ length: LEADERBOARD_TOP + 1 }, () => row)])
      expect(isLeaderboardReply({ ...reply, top }), JSON.stringify(top).slice(0, 80)).toBe(false);
    for (const me of [{ state: 'gone' }, { state: 'listed' }, { state: 'hidden', rating: 1000 }, { state: 'hidden', rating: 1000, games: 1 },
      { state: 'no-entry', rating: 1000, games: 1, provisional: 'yes' }, { state: 'inactive', rating: 1000, games: 1, provisional: true }, null, 'unrated'])
      expect(isLeaderboardReply({ ...reply, me }), JSON.stringify(me)).toBe(false);
    for (const v of [null, [], { top: [row], me: reply.me }, { ...reply, asOf: 1.5 }, { ...reply, top: null }, { ...reply, activeDays: 0 }, { top: [row], me: reply.me, asOf: 5 }]) expect(isLeaderboardReply(v), JSON.stringify(v)).toBe(false);
  });
});

describe('1438 the own line carries provisional from the server', () => {
  const own = (games: number, hidden: boolean) => ({ rating: { rating: 1100, games }, hidden, listed: null, lastRankedAt: 1 });
  it.each([['hidden', true], ['no-entry', false]] as const)('%s is provisional below RATING_PROVISIONAL_GAMES rated games', (state, hidden) => {
    expect(boardReply([], 'me', own(RATING_PROVISIONAL_GAMES - 1, hidden), 1, 30).me).toEqual({ state, rating: 1100, games: RATING_PROVISIONAL_GAMES - 1, provisional: true });
    expect(boardReply([], 'me', own(RATING_PROVISIONAL_GAMES, hidden), 1, 30).me).toEqual({ state, rating: 1100, games: RATING_PROVISIONAL_GAMES, provisional: false });
  });
});
