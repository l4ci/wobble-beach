import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { LEADERBOARD_TOP, PUBLIC_ID_PATTERN, RANKED_RULES, RATING_PROVISIONAL_GAMES, ROUTES, isLeaderboardReply, type LeaderboardReply } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import type { MemoryRatings, RatingBooker } from '../src/rating';
import type { StoredTicket } from '../src/match-store';
import { DEFAULT_LEADERBOARD_CONFIG, loadLeaderboardConfig, type LeaderboardConfig } from '../src/config';
import { accountHarness } from './account-saves-contract';
import { authDeps, login } from './match-http';
import { leaderboardContract } from './leaderboard-contract';
import { boardOrder, boardReply, type Listed, type Own } from '../src/leaderboard';
import { LEADERBOARD_GUEST_PER_MINUTE } from '../src/routes/leaderboard';

leaderboardContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); }, async (f, accountId, rating, games, at = f.proof.now()) => {
  (f.store.ratings as typeof f.store.ratings & MemoryRatings).seed(accountId, { rating, games }, at);
}, async (f, accountId, at) => {
  (f.store.ratings as typeof f.store.ratings & RatingBooker).hold({ id: `held-${accountId}`, accountId, opponentAccountId: accountId, rules: RANKED_RULES } as StoredTicket, at);
});

describe('1699 LEADERBOARD_ACTIVE_DAYS', () => {
  it('defaults to 30, takes a positive integer and refuses anything else', () => {
    expect(loadLeaderboardConfig({})).toEqual({ activeDays: 30, countryThreshold: 25, continentThreshold: 25 });
    expect(loadLeaderboardConfig({ LEADERBOARD_ACTIVE_DAYS: '' })).toEqual({ activeDays: 30, countryThreshold: 25, continentThreshold: 25 });
    expect(loadLeaderboardConfig({ LEADERBOARD_ACTIVE_DAYS: '7' })).toMatchObject({ activeDays: 7 });
    for (const bad of ['0', '-1', '1.5', 'x', '1e3']) expect(() => loadLeaderboardConfig({ LEADERBOARD_ACTIVE_DAYS: bad }), bad).toThrow('LEADERBOARD_ACTIVE_DAYS');
  });
});

describe('1333 GET /leaderboard', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  it('AC-2 answers a signed-in caller with no e-mail, account id or profile id anywhere; no-store; guests get 401', async () => {
    const { store, auth: authStore } = memoryWorld();
    const auth = authDeps(authStore);
    const app = await testApp({ store, ...auth.deps } as AppDeps);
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
    expect(body.me).toEqual({ state: 'listed', row: { rank: 2, name: 'Board bob', country: 'NL', rating: 1100, games: 3, provisional: true, you: true, publicId: expect.stringMatching(PUBLIC_ID_PATTERN) } });
    expect(Object.keys(body)).toEqual(['top', 'me', 'asOf', 'activeDays', 'regional']);
    expect(Object.keys(body.top[0])).toEqual(['rank', 'name', 'country', 'rating', 'games', 'provisional', 'you', 'publicId']);
    for (const a of accounts) for (const secret of [`${a.name}@example.com`, a.id, a.profileId]) expect(res.body, secret).not.toContain(secret);
    expect(res.body).not.toMatch(/@/);

    // A bearer without a session is not a guest: it stays the signed-in read and its 401 (#2322 AC-7).
    const refused = await app.inject({ method: 'GET', url: ROUTES.leaderboard.path, headers: { authorization: accounts[0]!.headers.authorization! } });
    expect(refused.statusCode).toBe(401);
    expect(refused.json()).toEqual({ error: expect.any(String) });
    expect(refused.headers['cache-control']).toBe('no-store');
  });
});

describe('2322 GET /leaderboard without an account', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  /** An app with ann (NL, 1500), ben (DE, 1400, hidden) and cid (DE, 1300); a continent board opens from two accounts, a country board from one. */
  async function guestBoard() {
    let now = 1_000_000;
    const { store, auth: authStore } = memoryWorld();
    const auth = authDeps(authStore, () => now);
    const app = await testApp({ store, ...auth.deps, leaderboard: { ...DEFAULT_LEADERBOARD_CONFIG, countryThreshold: 0, continentThreshold: 1 } } as AppDeps);
    closers.push(() => app.close());
    const seeded = store.ratings as typeof store.ratings & MemoryRatings;
    const ids: string[] = [];
    for (const [i, [name, country]] of ([['ann', 'NL'], ['ben', 'DE'], ['cid', 'DE']] as const).entries()) {
      const a = await login(app, store, auth.token, name);
      const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
      ids.push(id);
      seeded.seed(id, { rating: 1500 - 100 * i, games: 12 }, now);
      expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Board ${name}`, country, chosen: false } })).statusCode).toBe(200);
      if (name === 'ben') expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryVisibility.path, headers: a.headers, payload: { visibility: 'private' } })).statusCode).toBe(200);
    }
    const read = (query = '') => app.inject({ method: 'GET', url: ROUTES.leaderboard.path + query });
    return { app, store, seeded, ids, read, advance: (ms: number) => { now += ms; }, now: () => now };
  }

  it('AC-3 AC-4 answers the public rows only: no own position, no "you", no ids, hidden players left out', async () => {
    const b = await guestBoard();
    const res = await b.read();
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json<LeaderboardReply>();
    expect(isLeaderboardReply(body)).toBe(true);
    expect(body.me).toEqual({ state: 'guest' });
    expect(body.top.map(r => [r.rank, r.name, r.you])).toEqual([[1, 'Board ann', false], [2, 'Board cid', false]]);
    expect(Object.keys(body.top[0]!)).toEqual(['rank', 'name', 'country', 'rating', 'games', 'provisional', 'you', 'publicId']);
    expect(body.regional).toEqual([]);
    for (const secret of [...b.ids, 'prof-ann', 'prof-cid', 'Board ben']) expect(res.body, secret).not.toContain(secret);
    expect(res.body).not.toMatch(/@/);
  });

  it('AC-6 gives the regional boards of the country the guest names; an unknown country gets Global only', async () => {
    const b = await guestBoard();
    const de = (await b.read('?country=DE')).json<LeaderboardReply>();
    expect(de.regional.map(r => [r.scope, r.region, r.top.map(x => x.name), r.me])).toEqual([
      ['continent', 'EU', ['Board ann', 'Board cid'], { state: 'guest' }],
      ['country', 'DE', ['Board cid'], { state: 'guest' }],
    ]);
    for (const query of ['?country=XX', '?country=ZZ', '?country=de', '?country[]=DE']) {
      const res = await b.read(query);
      expect(res.statusCode, query).toBe(200);
      expect(res.json<LeaderboardReply>().regional, query).toEqual([]);
    }
  });

  it('AC-5 serves guests from the 30 s ranking: a settled rating shows only once the window has passed', async () => {
    const b = await guestBoard();
    const before = (await b.read('?country=DE')).json<LeaderboardReply>();
    b.seeded.seed(b.ids[2]!, { rating: 1600, games: 13 }, b.now());
    b.advance(29_999);
    expect((await b.read('?country=DE')).json<LeaderboardReply>()).toEqual(before);
    b.advance(1);
    expect((await b.read('?country=DE')).json<LeaderboardReply>().top.map(r => r.name)).toEqual(['Board cid', 'Board ann']);
  });

  it(`AC-5 limits guest reads to ${LEADERBOARD_GUEST_PER_MINUTE} a minute per address; signed-in reads keep no limit`, async () => {
    const b = await guestBoard();
    for (let i = 0; i < LEADERBOARD_GUEST_PER_MINUTE; i++) expect((await b.read()).statusCode).toBe(200);
    const over = await b.read();
    expect(over.statusCode).toBe(429);
    expect(over.json()).toEqual({ error: 'rate-limited' });
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    const other = await b.app.inject({ method: 'GET', url: ROUTES.leaderboard.path, remoteAddress: '10.9.8.7' });
    expect(other.statusCode).toBe(200);
  });
});

describe('1411 GET /leaderboard reads the ranked board from a cache of at most 30 s', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  /** An app on a clock the test moves, with `n` signed-in accounts, each rated and published as `Board <name>`. */
  async function board(names: readonly string[]) {
    let now = 1_000_000;
    const { store, auth: authStore } = memoryWorld();
    const auth = authDeps(authStore, () => now);
    const app = await testApp({ store, ...auth.deps } as AppDeps);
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
      expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryVisibility.path, headers: seat(name).headers, payload: { visibility: hidden ? 'private' : 'public' } })).statusCode).toBe(200);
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
    expect(ben.me).toEqual({ state: 'listed', row: { rank: 2, name: 'Board ben', country: 'NL', rating: 1400, games: 12, provisional: false, you: true, publicId: expect.stringMatching(PUBLIC_ID_PATTERN) } });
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
  const reply = { top: [row], me: { state: 'unrated' }, asOf: 5, activeDays: 30, regional: [] };

  it('accepts every caller state and an empty board', () => {
    for (const me of [{ state: 'listed', row: { ...row, you: true } }, { state: 'hidden', rating: 990, games: 2, provisional: true }, { state: 'no-entry', rating: 1010, games: 1, provisional: true }, { state: 'inactive', rating: 1010, games: 1, provisional: true, hidden: false }, { state: 'unrated' }])
      expect(isLeaderboardReply({ ...reply, me }), JSON.stringify(me)).toBe(true);
    expect(isLeaderboardReply({ top: [], me: { state: 'unrated' }, asOf: 0, activeDays: 30, regional: [] })).toBe(true);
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

describe('1699 isLeaderboardReply regional boards', () => {
  const row = { rank: 1, name: 'Nina', country: 'DE', rating: 1000, games: 3, provisional: true, you: false };
  const base = { top: [row], me: { state: 'unrated' }, asOf: 5, activeDays: 30 };
  const board = (scope: string, region: string) => ({ scope, region, top: [row], me: { state: 'unrated' } });
  it('accepts a continent board for a continent and a country board for a country', () => {
    expect(isLeaderboardReply({ ...base, regional: [board('continent', 'EU'), board('country', 'DE')] })).toBe(true);
  });
  it('refuses a missing list, a mixed-up scope, XX, an unknown region and more than two boards', () => {
    for (const regional of [undefined, null, [board('continent', 'DE')], [board('country', 'EU')], [board('country', 'XX')], [board('continent', 'AN')],
      [board('city', 'DE')], [board('country', 'DE'), board('country', 'DE'), board('country', 'DE')], [{ ...board('country', 'DE'), me: null }]])
      expect(isLeaderboardReply({ ...base, regional }), JSON.stringify(regional)).toBe(false);
  });
});

describe('1438 the own line carries provisional from the server', () => {
  const own = (games: number, hidden: boolean) => ({ rating: { rating: 1100, games }, hidden, listed: null, lastRankedAt: 1, country: null });
  it.each([['hidden', true], ['no-entry', false]] as const)('%s is provisional below RATING_PROVISIONAL_GAMES rated games', (state, hidden) => {
    expect(boardReply([], 'me', own(RATING_PROVISIONAL_GAMES - 1, hidden), 1, DEFAULT_LEADERBOARD_CONFIG).me).toEqual({ state, rating: 1100, games: RATING_PROVISIONAL_GAMES - 1, provisional: true });
    expect(boardReply([], 'me', own(RATING_PROVISIONAL_GAMES, hidden), 1, DEFAULT_LEADERBOARD_CONFIG).me).toEqual({ state, rating: 1100, games: RATING_PROVISIONAL_GAMES, provisional: false });
  });
});

describe('1699 S2 regional boards from the ranked list', () => {
  const listed = (id: string, rating: number, country: string): Listed => ({ id, rating, games: 12, at: 1, name: id, country, lastRankedAt: 1, publicId: `pub-${id}` });
  const ownOf = (l: Listed | null, country: string | null = l?.country ?? null): Own =>
    ({ rating: l ? { rating: l.rating, games: l.games } : null, hidden: false, listed: l, lastRankedAt: l ? 1 : null, country });
  const reply = (all: Listed[], caller: Listed, cfg: Partial<LeaderboardConfig> = {}) =>
    boardReply([...all].sort(boardOrder), caller.id, ownOf(caller), 1, { ...DEFAULT_LEADERBOARD_CONFIG, ...cfg });
  const de = (n: number, from = 0) => Array.from({ length: n }, (_, i) => listed(`de${from + i}`, 1000 + i, 'DE'));

  it('AC-2 AC-3 by default a region needs more than 25 active listed accounts, for the country and the continent alike', () => {
    const at25 = de(25);
    expect(reply(at25, at25[0]!).regional).toEqual([]);
    const at26 = de(26);
    const both = reply(at26, at26[0]!).regional;
    expect(both.map(b => [b.scope, b.region, b.top.length])).toEqual([['continent', 'EU', 26], ['country', 'DE', 26]]);
  });

  it('AC-3 keeps the country and the continent threshold apart', () => {
    const at26 = de(26);
    expect(reply(at26, at26[0]!, { continentThreshold: 25, countryThreshold: 40 }).regional.map(b => b.scope)).toEqual(['continent']);
    expect(reply(at26, at26[0]!, { continentThreshold: 40, countryThreshold: 25 }).regional.map(b => b.scope)).toEqual(['country']);
  });

  it('AC-5 ranks inside the region: 150th on Global, 3rd in DE; the top is capped like Global', () => {
    const us = Array.from({ length: 147 }, (_, i) => listed(`us${i}`, 2000 + i, 'US'));
    const me = listed('me', 1500, 'DE');
    const all = [...us, listed('de-a', 1700, 'DE'), listed('de-b', 1600, 'DE'), me, ...de(200)];
    const r = reply(all, me, { countryThreshold: 0, continentThreshold: 0 });
    expect(r.me).toMatchObject({ state: 'listed', row: { rank: 150 } });
    const country = r.regional.find(b => b.scope === 'country')!;
    expect(country.me).toMatchObject({ state: 'listed', row: { rank: 3, name: 'me', you: true } });
    expect(country.top.slice(0, 3).map(x => [x.rank, x.name, x.you])).toEqual([[1, 'de-a', false], [2, 'de-b', false], [3, 'me', true]]);
    expect(country.top).toHaveLength(LEADERBOARD_TOP);
    expect(r.regional.find(b => b.scope === 'continent')!.me).toMatchObject({ state: 'listed', row: { rank: 3 } });
  });

  it('AC-6 a caller without a flag or without an entry sees Global only', () => {
    const xx = listed('xx', 1200, 'XX');
    expect(reply([...de(30), xx], xx, { countryThreshold: 0, continentThreshold: 0 }).regional).toEqual([]);
    expect(boardReply(de(30).sort(boardOrder), 'none', ownOf(null), 1, { ...DEFAULT_LEADERBOARD_CONFIG, countryThreshold: 0, continentThreshold: 0 }).regional).toEqual([]);
  });

  it('AC-4 counts only the caller\'s region: 30 DE accounts open nothing for an FR caller', () => {
    const fr = listed('fr', 1200, 'FR');
    expect(reply([...de(30), fr], fr, { continentThreshold: 40 }).regional).toEqual([]);
    expect(reply([...de(30), fr], fr).regional.map(b => [b.scope, b.region])).toEqual([['continent', 'EU']]);
  });
});
