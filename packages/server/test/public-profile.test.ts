import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES, isPublicId, isPublicProfile, routePath, type LeaderboardReply, type PublicProfile } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import type { MemoryRatings } from '../src/rating';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { authDeps, login } from './match-http';
import { PUBLIC_PROFILE_PER_MINUTE } from '../src/routes/public-profile';

describe('2325 GET /profiles/:publicId', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  /** ann (NL, 1500, 12 games), ben (DE, 1400, hidden) and cid (DE, unrated): their public ids come from the guest board and the store. */
  async function profiles() {
    let now = 1_000_000;
    const store = memoryStore(), auth = authDeps(memoryAuthStore(), () => now);
    let storeReads = 0;
    const read = store.publicProfiles.read.bind(store.publicProfiles);
    store.publicProfiles.read = id => { storeReads++; return read(id); };
    const app = await buildApp({ store, ...auth.deps } as AppDeps);
    closers.push(() => app.close());
    const seeded = store.ratings as typeof store.ratings & MemoryRatings;
    const ids: Record<string, string> = {};
    for (const [name, country, rating] of [['ann', 'NL', 1500], ['ben', 'DE', 1400], ['cid', 'DE', null]] as const) {
      const a = await login(app, store, auth.token, name);
      const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
      ids[name] = id;
      if (rating !== null) seeded.seed(id, { rating, games: 12 }, now);
      expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Board ${name}`, country, chosen: false } })).statusCode).toBe(200);
      if (name === 'ben') expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryHidden.path, headers: a.headers, payload: { hidden: true } })).statusCode).toBe(200);
    }
    const entries = store.boardEntries as BoardEntryStore & MemoryBoardEntries;
    const publicIdOf = (name: string): string => entries.publicIdOf(ids[name]!)!;
    const get = (publicId: string, remoteAddress?: string) =>
      app.inject({ method: 'GET', url: routePath(ROUTES.publicProfile.path, { publicId }), ...(remoteAddress ? { remoteAddress } : {}) });
    return { app, store, ids, seeded, publicIdOf, get, storeReads: () => storeReads, advance: (ms: number) => { now += ms; } };
  }

  it('reads a public profile without an account: name, flag, level, rating and rank, nothing else', async () => {
    const p = await profiles();
    const board = (await p.app.inject({ method: 'GET', url: ROUTES.leaderboard.path })).json<LeaderboardReply>();
    const annId = board.top.find(r => r.name === 'Board ann')!.publicId!;
    expect(isPublicId(annId)).toBe(true);
    expect(annId).toBe(p.publicIdOf('ann'));
    const res = await p.get(annId);
    expect(res.statusCode).toBe(200);
    const body = res.json<PublicProfile>();
    expect(isPublicProfile(body)).toBe(true);
    expect(body).toEqual({ name: 'Board ann', country: 'NL', level: levelFor(0), rating: 1500, provisional: false, rank: 1 });
    expect(Object.keys(body)).toEqual(['name', 'country', 'level', 'rating', 'provisional', 'rank']);
    for (const secret of [...Object.values(p.ids), 'prof-ann', annId]) expect(res.body, secret).not.toContain(secret);
    expect(res.body).not.toMatch(/@/);
  });

  it('gives an unranked profile no rating and no rank', async () => {
    const p = await profiles();
    const body = (await p.get(p.publicIdOf('cid'))).json<PublicProfile>();
    expect(body).toEqual({ name: 'Board cid', country: 'DE', level: levelFor(0), rating: null, provisional: false, rank: null });
  });

  it('answers a hidden profile exactly like an unknown id: same status, body and headers, one store read each', async () => {
    const p = await profiles();
    const hiddenId = p.publicIdOf('ben');
    expect(isPublicId(hiddenId)).toBe(true);
    const unknownId = 'A'.repeat(22);
    const before = p.storeReads();
    const hidden = await p.get(hiddenId), unknown = await p.get(unknownId);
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
});
