import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES, isPublicId, isPublicProfile, routePath, type LeaderboardReply, type PublicProfile } from '@wobble/shared';
import { ECONOMY_VERSION, levelFor, newProfileStats } from '@wobble/shared/match';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { memoryLedgerStore, type LedgerEntry } from '../src/ledger';
import type { MemoryRatings } from '../src/rating';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { authDeps, login } from './match-http';
import { PUBLIC_PROFILE_PER_MINUTE } from '../src/routes/public-profile';

describe('2325 GET /profiles/:publicId', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  /** What ann and cid publish: ann bought the head shape, the antlers, the colour and the ball; cid owns only free items. */
  const WORN = { skin: 'spiky', parts: ['antlers', 'apron'], color: 'Lila', ball: 'ball:swirl' };
  const BOUGHT = ['spiky', 'antlers', 'color:Lila', 'ball:swirl'];

  /**
   * ann (NL, 1500, 12 games), ben (DE, 1400, private) and cid (DE, unrated): their public ids come from the guest board and the store.
   * ann and cid publish `WORN`; ben publishes no look, as a client from before #2325 T2.
   */
  async function profiles() {
    let now = 1_000_000;
    const ledger = memoryLedgerStore();
    const { store, auth: authStore } = memoryWorld(Date.now, ledger);
    const auth = authDeps(authStore, () => now);
    let storeReads = 0;
    const read = store.publicProfiles.read.bind(store.publicProfiles);
    store.publicProfiles.read = id => { storeReads++; return read(id); };
    const app = await testApp({ store, ...auth.deps } as AppDeps);
    closers.push(() => app.close());
    const seeded = store.ratings as typeof store.ratings & MemoryRatings;
    const ids: Record<string, string> = {}, headers: Record<string, Record<string, string>> = {};
    for (const [name, country, rating] of [['ann', 'NL', 1500], ['ben', 'DE', 1400], ['cid', 'DE', null]] as const) {
      const a = await login(app, store, auth.token, name);
      const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
      ids[name] = id; headers[name] = a.headers;
      if (rating !== null) seeded.seed(id, { rating, games: 12 }, now);
      if (name === 'ann') {
        const buy = (itemId: string, i: number): LedgerEntry => ({ ticketId: null, accountId: id, profileId: 'prof-ann', source: 'purchase', requestId: `buy-${i}`, itemId, gold: -10, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: 1 });
        ledger.post(id, 'prof-ann', () => ({ result: undefined, entries: BOUGHT.map(buy), balance: { gold: 0, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 } }));
      }
      const look = name === 'ben' ? {} : { look: WORN };
      expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Board ${name}`, country, chosen: false, ...look } })).statusCode).toBe(200);
      if (name === 'ben') expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryVisibility.path, headers: a.headers, payload: { visibility: 'private' } })).statusCode).toBe(200);
    }
    const entries = store.boardEntries as BoardEntryStore & MemoryBoardEntries;
    const publicIdOf = (name: string): string => entries.publicIdOf(ids[name]!)!;
    const get = (publicId: string, remoteAddress?: string) =>
      app.inject({ method: 'GET', url: routePath(ROUTES.publicProfile.path, { publicId }), ...(remoteAddress ? { remoteAddress } : {}) });
    return { app, store, ids, headers, seeded, publicIdOf, get, login: (name: string) => login(app, store, auth.token, name), storeReads: () => storeReads, advance: (ms: number) => { now += ms; } };
  }

  const NO_STATS = { matches: 0, wins: 0, bestStreak: 0, onlineWins: 0, smashes: 0, seconds: 0 };

  it('reads a public profile without an account: name, flag, level, rating, rank, statistics and look, nothing else', async () => {
    const p = await profiles();
    const board = (await p.app.inject({ method: 'GET', url: ROUTES.leaderboard.path })).json<LeaderboardReply>();
    const annId = board.top.find(r => r.name === 'Board ann')!.publicId!;
    expect(isPublicId(annId)).toBe(true);
    expect(annId).toBe(p.publicIdOf('ann'));
    const res = await p.get(annId);
    expect(res.statusCode).toBe(200);
    const body = res.json<PublicProfile>();
    expect(isPublicProfile(body)).toBe(true);
    expect(body).toEqual({ name: 'Board ann', country: 'NL', level: levelFor(0), rating: 1500, provisional: false, rank: 1, stats: NO_STATS, look: { ...WORN, parts: ['antlers'] } });
    expect(Object.keys(body)).toEqual(['name', 'country', 'level', 'rating', 'provisional', 'rank', 'stats', 'look']);
    expect(Object.keys(body.stats)).toEqual(['matches', 'wins', 'bestStreak', 'onlineWins', 'smashes', 'seconds']);
    expect(Object.keys(body.look!)).toEqual(['skin', 'parts', 'color', 'ball']);
    for (const secret of [...Object.values(p.ids), 'prof-ann', annId]) expect(res.body, secret).not.toContain(secret);
    expect(res.body).not.toMatch(/@/);
  });

  it('gives an unranked profile no rating and no rank', async () => {
    const p = await profiles();
    const body = (await p.get(p.publicIdOf('cid'))).json<PublicProfile>();
    expect(body).toMatchObject({ name: 'Board cid', country: 'DE', level: levelFor(0), rating: null, provisional: false, rank: null });
  });

  it('drops published parts, head shape, colour and ball the account does not own: the free look stands in', async () => {
    const p = await profiles();
    const ann = (await p.get(p.publicIdOf('ann'))).json<PublicProfile>(), cid = (await p.get(p.publicIdOf('cid'))).json<PublicProfile>();
    expect(ann.look).toEqual({ skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' });
    expect(cid.look).toEqual({ skin: 'bumps', parts: [], color: 'Orange', ball: 'ball:logo' });
  });

  it('reads no look for an entry its client published without one (a client from before T2)', async () => {
    const p = await profiles();
    expect((await p.app.inject({ method: 'PUT', url: ROUTES.boardEntryVisibility.path, headers: p.headers.ben!, payload: { visibility: 'public' } })).statusCode).toBe(200);
    const ben = await p.get(p.publicIdOf('ben'));
    expect(ben.statusCode).toBe(200);
    expect(ben.json<PublicProfile>().look).toBeNull();
  });

  it('counts the statistics the server holds: the frozen baseline plus the verified counters; zeros without either', async () => {
    const p = await profiles();
    await p.store.achievements.freezeBaseline(p.ids.ann!, 'prof-ann', {
      stats: { ...newProfileStats(), games: 40, wins: 25, bestStreak: 6, onlineWins: 9, smashes: 120, seconds: 7200, longestRally: 50 }, inventory: [], claims: {}, at: 1,
    });
    // Another profile of the same account never counts: only the profile on the board.
    await p.store.achievements.freezeBaseline(p.ids.ann!, 'prof-other', { stats: { ...newProfileStats(), games: 999 }, inventory: [], claims: {}, at: 1 });
    const ann = (await p.get(p.publicIdOf('ann'))).json<PublicProfile>();
    expect(ann.stats).toEqual({ matches: 40, wins: 25, bestStreak: 6, onlineWins: 9, smashes: 120, seconds: 7200 });
    expect((await p.get(p.publicIdOf('cid'))).json<PublicProfile>().stats).toEqual(NO_STATS);
  });

  it('#2325 T3 option (a): answers a private profile exactly like an unknown id: same status, body and headers, one store read each', async () => {
    const p = await profiles();
    const privateId = p.publicIdOf('ben');
    expect(isPublicId(privateId)).toBe(true);
    const unknownId = 'A'.repeat(22);
    const before = p.storeReads();
    const hidden = await p.get(privateId), unknown = await p.get(unknownId);
    expect(p.storeReads() - before).toBe(2);
    for (const res of [hidden, unknown]) {
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not-found' });
    }
    const headers = (r: typeof hidden) => Object.fromEntries(Object.entries(r.headers).filter(([k]) => k !== 'date' && !k.startsWith('x-ratelimit')));
    expect(headers(hidden)).toEqual(headers(unknown));
    expect(hidden.body).toBe(unknown.body);
  });

  it('answers a malformed id 404 without a store read', async () => {
    const p = await profiles();
    const before = p.storeReads();
    for (const id of ['short', 'A'.repeat(23), `${'A'.repeat(21)}!`]) {
      const res = await p.get(id);
      expect(res.statusCode, id).toBe(404);
      expect(res.json(), id).toEqual({ error: 'not-found' });
    }
    expect(p.storeReads()).toBe(before);
  });

  it('serves two reads inside 30 s from one store read; a change shows once the window has passed', async () => {
    const p = await profiles();
    const id = p.publicIdOf('ann');
    const before = p.storeReads();
    const first = (await p.get(id)).json<PublicProfile>();
    p.seeded.seed(p.ids.ann!, { rating: 1600, games: 13 }, 1_000_000);
    p.advance(29_999);
    expect((await p.get(id)).json<PublicProfile>()).toEqual(first);
    expect(p.storeReads() - before).toBe(1);
    p.advance(1);
    expect((await p.get(id)).json<PublicProfile>().rating).toBe(1600);
    expect(p.storeReads() - before).toBe(2);
  });

  it(`limits reads to ${PUBLIC_PROFILE_PER_MINUTE} a minute per address, signed in or not`, async () => {
    const p = await profiles();
    const id = p.publicIdOf('ann');
    for (let i = 0; i < PUBLIC_PROFILE_PER_MINUTE; i++) expect((await p.get(id)).statusCode).toBe(200);
    const over = await p.get(id);
    expect(over.statusCode).toBe(429);
    expect(over.json()).toEqual({ error: 'rate-limited' });
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    expect((await p.get(id, '10.9.8.7')).statusCode).toBe(200);
  });

  it('drops an account whose deletion is pending or done', async () => {
    const p = await profiles();
    const id = p.publicIdOf('ann');
    await p.store.boardEntries.deleteAllForAccount(p.ids.ann!);
    expect((await p.get(id)).statusCode).toBe(404);
  });

  it('2365 tells the owner its own public id with the board entry, hidden too; an account without an entry gets none', async () => {
    const p = await profiles();
    for (const name of ['ann', 'ben']) {
      const res = await p.app.inject({ method: 'GET', url: ROUTES.boardEntryRead.path, headers: p.headers[name] });
      expect(res.statusCode).toBe(200);
      expect(res.json<{ publicId?: string }>().publicId).toBe(p.publicIdOf(name));
    }
    const dan = await p.login('dan');
    const res = await p.app.inject({ method: 'GET', url: ROUTES.boardEntryRead.path, headers: dan.headers });
    expect(res.json<{ profileId: string | null }>().profileId).toBeNull();
    expect(res.json()).not.toHaveProperty('publicId');
  });
});
