import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RANKED_RULES, ROUTES, isAccountRating, isMatchTicketStatus, routePath, type VerifiedResult } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { eloStep, type MemoryRatings, type RatingBooker } from '../src/rating';
import type { StoredTicket } from '../src/match-store';
import { accountHarness } from './account-saves-contract';
import { authDeps, login } from './match-http';
import { ratingContract } from './rating-contract';

/** Makes every later rating of a ticket of `accountId` throw `fault()`. */
const breakRating = (fault: () => Error) => async (f: Awaited<ReturnType<typeof accountHarness>>, accountId: string) => {
  const booker = f.store.ratings as typeof f.store.ratings & RatingBooker, rate = booker.rate.bind(booker);
  vi.spyOn(booker, 'rate').mockImplementation((t, result, at) => {
    if (t.accountId === accountId || t.opponentAccountId === accountId) throw fault();
    rate(t, result, at);
  });
};
const make = () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); };
ratingContract('memory', make, breakRating(() => new RangeError('poisoned rating')), { make, cut: (f, accountId, fault) => breakRating(fault)(f, accountId) });

describe('1331 Elo step (D5: start 1000, K 40 for the first 10 games, then 20)', () => {
  it('moves two equal provisional seats by 20 each, two equal settled seats by 10 each', () => {
    expect(eloStep([{ rating: 1000, games: 0 }, { rating: 1000, games: 0 }], 0)).toEqual([{ rating: 1020, games: 1 }, { rating: 980, games: 1 }]);
    expect(eloStep([{ rating: 1000, games: 10 }, { rating: 1000, games: 25 }], 1)).toEqual([{ rating: 990, games: 11 }, { rating: 1010, games: 26 }]);
  });

  it('uses K 40 through the 10th game (games 0..9 before it) and K 20 from the 11th on', () => {
    expect(eloStep([{ rating: 1000, games: 9 }, { rating: 1000, games: 9 }], 0)[0]).toEqual({ rating: 1020, games: 10 });
    expect(eloStep([{ rating: 1000, games: 10 }, { rating: 1000, games: 10 }], 0)[0]).toEqual({ rating: 1010, games: 11 });
  });

  it('moves a provisional seat twice as far as a settled one in the same game', () => {
    expect(eloStep([{ rating: 1000, games: 3 }, { rating: 1000, games: 15 }], 0)).toEqual([{ rating: 1020, games: 4 }, { rating: 990, games: 16 }]);
  });

  it('gives a favourite less for a win and costs it more for a loss', () => {
    // 1200 against 1000: expected 0.7597; settled K 20 gives round(4.81) = 5 for the win, round(15.19) = 15 for the loss.
    expect(eloStep([{ rating: 1200, games: 30 }, { rating: 1000, games: 30 }], 0)).toEqual([{ rating: 1205, games: 31 }, { rating: 995, games: 31 }]);
    expect(eloStep([{ rating: 1200, games: 30 }, { rating: 1000, games: 30 }], 1)).toEqual([{ rating: 1185, games: 31 }, { rating: 1015, games: 31 }]);
  });

  it('stores integers, and with equal K the two changes are exact opposites for any pair of ratings', () => {
    for (const games of [0, 10]) for (let a = 400; a <= 2000; a += 7) for (const b of [400, 873, 1000, 1499, 2000]) for (const winner of [0, 1] as const) {
      const [x, y] = eloStep([{ rating: a, games }, { rating: b, games }], winner);
      expect(Number.isInteger(x.rating) && Number.isInteger(y.rating)).toBe(true);
      expect(x.rating - a + (y.rating - b), `${a} ${b} ${winner}`).toBe(0);
    }
  });
});

describe('1331 GET /account/rating', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  it('AC-3 answers the same rating on two devices of one account; unrated reads { rating: null }; no session is 401', async () => {
    const { store, auth: authStore } = memoryWorld();
    const auth = authDeps(authStore);
    const app = await testApp({ store, ...auth.deps } as AppDeps);
    closers.push(() => app.close());
    const phone = await login(app, store, auth.token, 'rated'), laptop = await login(app, store, auth.token, 'rated');
    const other = await login(app, store, auth.token, 'opponent');
    const idOf = async (headers: Record<string, string>) => (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers })).json<{ accountId: string }>().accountId;
    const read = (headers: Record<string, string>) => app.inject({ method: 'GET', url: ROUTES.accountRating.path, headers });

    const before = await read(phone.headers);
    expect(before.statusCode).toBe(200);
    expect(before.headers['cache-control']).toBe('no-store');
    expect(before.json()).toEqual({ rating: null });
    expect(isAccountRating(before.json())).toBe(true);

    // A settled ranked ticket the account won, booked the way the memory match store books it.
    const t = { id: 'rk', ranked: true, accountId: await idOf(phone.headers), opponentAccountId: await idOf(other.headers), rules: RANKED_RULES } as StoredTicket;
    (store.ratings as typeof store.ratings & RatingBooker).rate(t, { winner: 0 } as VerifiedResult, 1);
    const [a, b] = await Promise.all([read(phone.headers), read(laptop.headers)]);
    expect(a.json()).toEqual({ rating: 1020, games: 1, provisional: true });
    expect(b.json()).toEqual(a.json());
    expect(isAccountRating(a.json())).toBe(true);
    expect((await read(other.headers)).json()).toEqual({ rating: 980, games: 1, provisional: true });
    expect(Object.keys(a.json())).toEqual(['rating', 'games', 'provisional']);

    expect((await app.inject({ method: 'GET', url: ROUTES.accountRating.path })).statusCode).toBe(401);
  });
});

describe('1331 isAccountRating', () => {
  it('accepts a rated or an unrated reply and refuses anything else', () => {
    expect(isAccountRating({ rating: 1000, games: 3, provisional: true })).toBe(true);
    expect(isAccountRating({ rating: null })).toBe(true);
    for (const v of [null, {}, { rating: 1000 }, { rating: 1000.5, games: 1, provisional: true }, { rating: 1000, games: 0, provisional: true }, { rating: '1000', games: 1, provisional: false }, { rating: 1000, games: 1, provisional: 'yes' }])
      expect(isAccountRating(v), JSON.stringify(v)).toBe(false);
  });
});

describe('1424 the seat\'s rating step on a ranked ticket\'s status', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { vi.restoreAllMocks(); for (const close of closers.splice(0)) await close(); });

  it('AC-1/AC-3 each seat reads its own before/after; first game, provisional, held, unranked and pending each read as their own', async () => {
    const { store, auth: authStore } = memoryWorld();
    const auth = authDeps(authStore);
    const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } } as AppDeps);
    closers.push(() => app.close());
    const winner = await login(app, store, auth.token, 'winner'), loser = await login(app, store, auth.token, 'loser');
    const idOf = async (headers: Record<string, string>) => (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers })).json<{ accountId: string }>().accountId;
    const [a, b] = [await idOf(winner.headers), await idOf(loser.headers)];
    const result = { ticketId: 'x', mode: 'online', version: 'v', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [0, 0], ticks: 100, playSeconds: 10, checksum: 1 } as VerifiedResult;
    const tickets = new Map<string, StoredTicket>();
    const settled = (id: string, ranked: boolean, status: StoredTicket['status'] = 'settled') => {
      const t = { id, ranked, status, accountId: a, opponentAccountId: b, rules: RANKED_RULES, result: { ...result, ticketId: id }, evidenceAt: 1, expiresAt: 0 } as unknown as StoredTicket;
      tickets.set(id, t);
      return t;
    };
    vi.spyOn(store.matches, 'status').mockImplementation(async (_p, _d, id) => tickets.get(id) ?? null);
    const booker = store.ratings as typeof store.ratings & RatingBooker & MemoryRatings;
    const read = async (who: { headers: Record<string, string> }, id: string) => {
      const res = await app.inject({ method: 'GET', url: routePath(ROUTES.matchStatus.path, { id }), headers: who.headers });
      expect(res.statusCode, id).toBe(200);
      expect(isMatchTicketStatus(res.json()), id).toBe(true);
      return res.json<{ verdict?: { rating?: unknown } }>().verdict?.rating;
    };

    // The first rated game of both: no rating before it (before null), provisional.
    booker.rate(settled('rk1', true), result, 1);
    expect(await read(winner, 'rk1')).toEqual({ kind: 'rated', before: null, after: 1020, games: 1, provisional: true });
    expect(await read(loser, 'rk1')).toEqual({ kind: 'rated', before: null, after: 980, games: 1, provisional: true });
    // The 11th rated game of a seasoned pair: both ratings before it, no longer provisional.
    booker.seed(a, { rating: 1200, games: 30 }, 1); booker.seed(b, { rating: 1000, games: 9 }, 1);
    booker.rate(settled('rk2', true), result, 2);
    expect(await read(winner, 'rk2')).toEqual({ kind: 'rated', before: 1200, after: 1205, games: 31, provisional: false });
    expect(await read(loser, 'rk2')).toEqual({ kind: 'rated', before: 1000, after: 990, games: 10, provisional: false });
    // A ranked result that changed no rating (held pair): the same neutral answer for both seats, no reason.
    booker.hold(settled('rk3', true), 3);
    expect(await read(winner, 'rk3')).toEqual({ kind: 'unrated' });
    expect(await read(loser, 'rk3')).toEqual({ kind: 'unrated' });
    // A ranked ticket settled before #1424 kept no step: no rating field, so the client shows "unknown", never "no change".
    // Unranked or still open: no rating field either.
    settled('rk0', true);
    settled('ru1', false);
    settled('ro1', true, 'open');
    for (const id of ['rk0', 'ru1', 'ro1']) expect(await read(winner, id), id).toBeUndefined();
  });
});
