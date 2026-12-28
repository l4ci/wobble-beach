import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InjectOptions } from 'fastify';
import { ROUTES, isFriendSearchReply, isFriendsOnlyProfile, isFriendsReply, isPublicProfile, routePath, type BoardEntry, type FriendSearchReply, type FriendsReply, type LeaderboardReply } from '@wobble/shared';
import { memoryWorld } from '../src/memory-world';
import type { AppDeps } from '../src/app';
import { FRIEND_SEARCHES_PER_HOUR, FRIEND_SEARCHES_PER_MINUTE } from '../src/routes/friends';
import { testApp } from './test-app';
import type { MemoryRatings } from '../src/rating';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { authDeps, login, type Account } from './match-http';
import type { MemoryMatches } from '../src/match-store';
import { seedTicket } from './friends-contract';


describe('2326 friends routes, Friends profiles and the board', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of closers.splice(0)) await close(); });

  /** ann, ben, cid and dan, all published and rated; `bare` is signed in without an entry. */
  async function world(requestLog?: (line: string) => void) {
    let now = 1_000_000;
    const { store, auth: authStore } = memoryWorld();
    const auth = authDeps(authStore, () => now);
    const app = await testApp({ store, ...auth.deps, ...(requestLog ? { requestLog } : {}) } as AppDeps);
    closers.push(() => app.close());
    const seeded = store.ratings as typeof store.ratings & MemoryRatings;
    const entries = store.boardEntries as BoardEntryStore & MemoryBoardEntries;
    const who: Record<string, Account> = {}, ids: Record<string, string> = {}, accounts: Record<string, string> = {};
    for (const [i, name] of ['ann', 'ben', 'cid', 'dan', 'bare'].entries()) {
      const a = await login(app, store, auth.token, name);
      const accountId = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
      who[name] = a;
      accounts[name] = accountId;
      if (name === 'bare') continue;
      seeded.seed(accountId, { rating: 1500 - 10 * i, games: 12 }, now);
      expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Board ${name}`, country: 'DE', chosen: false } })).statusCode).toBe(200);
      ids[name] = entries.publicIdOf(accountId)!;
    }
    const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, as?: string, payload?: unknown) => {
      const opts: InjectOptions = { method, url, ...(as ? { headers: who[as]!.headers } : {}), ...(payload === undefined ? {} : { payload: payload as object }) };
      return app.inject(opts);
    };
    const send = (as: string, to: string) => call('POST', ROUTES.friendRequestSend.path, as, { publicId: ids[to] ?? to });
    const accept = (as: string, from: string) => call('POST', routePath(ROUTES.friendRequestAccept.path, { publicId: ids[from]! }), as);
    const list = async (as: string) => { const r = await call('GET', ROUTES.friendsRead.path, as); expect(r.statusCode).toBe(200); return r.json<FriendsReply>(); };
    const visibility = (as: string, v: string) => call('PUT', ROUTES.boardEntryVisibility.path, as, { visibility: v });
    const profile = (of: string, as?: string) => call('GET', routePath(ROUTES.publicProfile.path, { publicId: ids[of]! }), as);
    /** A settled online match `seat0` against `seat1` that `winner` (a seat) won (#2329). */
    const match = (id: string, seat0: string, seat1: string, winner: 0 | 1) =>
      (store.matches as MemoryMatches).seed(seedTicket({ id, seat0: accounts[seat0]!, seat1: accounts[seat1]!, mode: 'online', status: 'settled', winner }, now));
    return { app, store, ids, headers: (as: string) => who[as]!.headers, call, send, accept, list, visibility, profile, match, advance: (ms: number) => { now += ms; } };
  }

  it('AC-1 AC-2 a request from a profile, accepted by the receiver: both lists show the other', async () => {
    const w = await world();
    const sent = await w.send('ann', 'ben');
    expect(sent.statusCode).toBe(200);
    expect(sent.json()).toEqual({ result: 'sent' });
    expect(sent.headers['cache-control']).toBe('no-store');
    const incoming = await w.list('ben');
    expect(isFriendsReply(incoming)).toBe(true);
    expect(incoming.incoming.map(r => r.player.name)).toEqual(['Board ann']);
    // The sender cannot accept for the receiver.
    expect((await w.accept('ann', 'ben')).statusCode).toBe(404);
    const accepted = await w.accept('ben', 'ann');
    expect(accepted.statusCode).toBe(204);
    expect((await w.list('ann')).friends.map(p => p.name)).toEqual(['Board ben']);
    expect((await w.list('ben')).friends.map(p => p.name)).toEqual(['Board ann']);
    // Nothing of an account id leaves the server.
    const body = (await w.call('GET', ROUTES.friendsRead.path, 'ann')).body;
    expect(body).not.toMatch(/@/);
    expect(body).not.toContain('prof-');
  });

  it('answers refusals as `{ error }` with the documented statuses', async () => {
    const w = await world();
    const refusal = async (res: Awaited<ReturnType<typeof w.send>>, status: number, error: string) => { expect(res.statusCode, error).toBe(status); expect(res.json()).toEqual({ error }); };
    await refusal(await w.send('ann', 'ann'), 400, 'self');
    await refusal(await w.send('ann', 'A'.repeat(22)), 404, 'not-found');
    await refusal(await w.send('bare', 'ann'), 409, 'no-entry');
    expect((await w.send('ann', 'ben')).statusCode).toBe(200);
    await refusal(await w.send('ann', 'ben'), 409, 'already-requested');
    await refusal(await w.call('DELETE', routePath(ROUTES.friendRemove.path, { publicId: w.ids.ben! }), 'ann'), 404, 'no-request');
    expect((await w.call('POST', routePath(ROUTES.friendRequestDecline.path, { publicId: w.ids.ann! }), 'ben')).statusCode).toBe(204);
    await refusal(await w.send('ann', 'ben'), 409, 'cooldown');
    expect((await w.send('cid', 'dan')).statusCode).toBe(200);
    expect((await w.call('DELETE', routePath(ROUTES.friendRequestWithdraw.path, { publicId: w.ids.dan! }), 'cid')).statusCode).toBe(204);
    await refusal(await w.call('DELETE', routePath(ROUTES.friendRequestWithdraw.path, { publicId: w.ids.dan! }), 'cid'), 404, 'no-request');
    // A malformed body or id, and no session.
    expect((await w.call('POST', ROUTES.friendRequestSend.path, 'ann', { publicId: 'short' })).statusCode).toBe(400);
    expect((await w.call('PUT', ROUTES.friendSettings.path, 'ann', { allowRequests: 'yes' })).statusCode).toBe(400);
    // 2475: an unknown top-level key next to a valid body.
    await refusal(await w.call('POST', ROUTES.friendRequestSend.path, 'ann', { publicId: w.ids.ben, extra: 1 }), 400, 'invalid-friend-request');
    await refusal(await w.call('PUT', ROUTES.friendSettings.path, 'ann', { allowRequests: true, extra: 1 }), 400, 'invalid-friend-request');
    expect((await w.call('GET', ROUTES.friendsRead.path)).statusCode).toBe(401);
    expect((await w.call('POST', ROUTES.friendRequestSend.path, undefined, { publicId: w.ids.ben })).statusCode).toBe(401);
  });

  it('AC-5 with requests switched off a request reads exactly like an unknown id', async () => {
    const w = await world();
    expect((await w.call('PUT', ROUTES.friendSettings.path, 'ben', { allowRequests: false })).statusCode).toBe(204);
    expect((await w.list('ben')).allowRequests).toBe(false);
    const off = await w.send('ann', 'ben'), unknown = await w.send('ann', 'A'.repeat(22));
    for (const res of [off, unknown]) expect(res.statusCode).toBe(404);
    expect(off.body).toBe(unknown.body);
    const headers = (r: typeof off) => Object.keys(r.headers).filter(k => k !== 'date').sort();
    expect(headers(off)).toEqual(headers(unknown));
  });

  it('accepts `friends` as a visibility: hidden for old clients, off the leaderboard like a private profile', async () => {
    const w = await world();
    const set = await w.visibility('ben', 'friends');
    expect(set.statusCode).toBe(200);
    expect(set.json<BoardEntry>()).toMatchObject({ visibility: 'friends', hidden: true });
    expect((await w.call('GET', ROUTES.boardEntryRead.path, 'ben')).json<BoardEntry>()).toMatchObject({ visibility: 'friends', hidden: true });
    // A publish keeps it.
    expect((await w.call('PUT', ROUTES.boardEntryWrite.path, 'ben', { profileId: 'prof-ben', name: 'Board ben', country: 'NL', chosen: false })).json<BoardEntry>()).toMatchObject({ visibility: 'friends', hidden: true });
    expect((await w.visibility('cid', 'private')).statusCode).toBe(200);
    w.advance(60_000);
    const board = (await w.call('GET', ROUTES.leaderboard.path)).json<LeaderboardReply>();
    expect(board.top.map(r => r.name)).toEqual(['Board ann', 'Board dan']);
    expect((await w.call('GET', ROUTES.leaderboard.path, 'ben')).json<LeaderboardReply>().me).toMatchObject({ state: 'hidden' });
  });

  it('2329 AC-1 AC-3 AC-5 the score on the friends list and a friend\'s profile, never for a non-friend or a guest', async () => {
    const w = await world();
    w.match('m1', 'ann', 'ben', 0);
    w.match('m2', 'ben', 'ann', 0);
    w.match('m3', 'ann', 'ben', 0);
    w.match('m4', 'ann', 'cid', 0);
    expect((await w.send('ann', 'ben')).statusCode).toBe(200);
    expect((await w.accept('ben', 'ann')).statusCode).toBe(204);
    expect((await w.send('ann', 'dan')).statusCode).toBe(200);
    expect((await w.accept('dan', 'ann')).statusCode).toBe(204);
    const ann = await w.list('ann');
    expect(isFriendsReply(ann)).toBe(true);
    expect(ann.friends.map(p => [p.name, p.score])).toEqual([['Board ben', { won: 2, lost: 1 }], ['Board dan', { won: 0, lost: 0 }]]);
    expect((await w.list('ben')).friends.map(p => p.score)).toEqual([{ won: 1, lost: 2 }]);
    const friend = await w.profile('ben', 'ann');
    expect(isPublicProfile(friend.json())).toBe(true);
    expect(friend.json()).toMatchObject({ relation: 'friend', score: { won: 2, lost: 1 } });
    expect((await w.profile('ann', 'ben')).json()).toMatchObject({ relation: 'friend', score: { won: 1, lost: 2 } });
    expect((await w.profile('ann', 'dan')).json()).toMatchObject({ relation: 'friend', score: { won: 0, lost: 0 } });
    // cid played ann but is no friend; a guest has no relation at all.
    const stranger = (await w.profile('ann', 'cid')).json<Record<string, unknown>>();
    expect(stranger).toMatchObject({ relation: 'none' });
    expect(stranger).not.toHaveProperty('score');
    expect((await w.profile('ann')).json()).not.toHaveProperty('score');
    expect((await w.profile('ann', 'ann')).json()).not.toHaveProperty('score');
  });

  describe('a Friends profile', () => {
    async function friendsOnly() {
      const w = await world();
      expect((await w.send('ann', 'ben')).statusCode).toBe(200);
      expect((await w.accept('ben', 'ann')).statusCode).toBe(204);
      expect((await w.visibility('ben', 'friends')).statusCode).toBe(200);
      return w;
    }

    it('a non-friend sees the private page: the name and whether it can ask, never the profile', async () => {
      const w = await friendsOnly();
      const res = await w.profile('ben', 'cid');
      expect(res.statusCode).toBe(403);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(isFriendsOnlyProfile(res.json())).toBe(true);
      expect(res.json()).toEqual({ error: 'friends-only', name: 'Board ben', canRequest: true, relation: 'none' });
      expect((await w.send('cid', 'ben')).statusCode).toBe(200);
      expect((await w.profile('ben', 'cid')).json()).toEqual({ error: 'friends-only', name: 'Board ben', canRequest: false, relation: 'outgoing' });
    });

    it('a friend and the owner get the full profile with their relation', async () => {
      const w = await friendsOnly();
      const friend = await w.profile('ben', 'ann');
      expect(friend.statusCode).toBe(200);
      expect(isPublicProfile(friend.json())).toBe(true);
      expect(friend.json()).toMatchObject({ name: 'Board ben', relation: 'friend', canRequest: false });
      const owner = await w.profile('ben', 'ben');
      expect(owner.statusCode).toBe(200);
      expect(owner.json()).toMatchObject({ name: 'Board ben', relation: 'self', canRequest: false });
    });

    it('a read without a session gets the private page with canRequest false and no relation', async () => {
      const w = await friendsOnly();
      const res = await w.profile('ben');
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: 'friends-only', name: 'Board ben', canRequest: false });
    });

    it('a private profile stays not found for a friend too', async () => {
      const w = await friendsOnly();
      expect((await w.visibility('ben', 'private')).statusCode).toBe(200);
      const res = await w.profile('ben', 'ann');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not-found' });
    });
  });

  it('a public profile read with a session carries relation and canRequest; without one it carries neither', async () => {
    const w = await world();
    expect((await w.profile('dan', 'ann')).json()).toMatchObject({ name: 'Board dan', relation: 'none', canRequest: true });
    expect((await w.profile('dan', 'bare')).json()).toMatchObject({ relation: 'none', canRequest: false });
    const guest = (await w.profile('dan')).json<Record<string, unknown>>();
    expect(guest).not.toHaveProperty('relation');
    expect(guest).not.toHaveProperty('canRequest');
  });

  describe('3067 the player search', () => {
    const search = (w: Awaited<ReturnType<typeof world>>, as: string | undefined, q: unknown) => w.call('POST', ROUTES.friendSearch.path, as, { q });

    it('AC-3 answers each found player with the relation, and nothing of a number, account or profile id', async () => {
      const w = await world();
      expect((await w.send('ann', 'ben')).statusCode).toBe(200);
      expect((await w.send('cid', 'ann')).statusCode).toBe(200);
      const res = await search(w, 'ann', 'board');
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const body = res.json<FriendSearchReply>();
      expect(isFriendSearchReply(body)).toBe(true);
      expect(body.players.map(r => [r.player.name, r.relation])).toEqual([['Board ben', 'outgoing'], ['Board cid', 'incoming'], ['Board dan', 'none']]);
      for (const r of body.players) {
        expect(Object.keys(r).sort()).toEqual(['player', 'relation']);
        expect(Object.keys(r.player).sort()).toEqual(['country', 'level', 'look', 'name', 'publicId']);
      }
      // A found player takes the existing request.
      expect((await w.send('ann', body.players[2]!.player.publicId)).json()).toEqual({ result: 'sent' });
    });

    it('AC-5 answers byte for byte the same for a private, a switched off, an unknown and an unreadable text', async () => {
      const w = await world();
      expect((await w.visibility('ben', 'private')).statusCode).toBe(200);
      expect((await w.call('PUT', ROUTES.friendSettings.path, 'cid', { allowRequests: false })).statusCode).toBe(204);
      const answers: Awaited<ReturnType<typeof search>>[] = [];
      const session = await w.app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: w.headers('ben') });
      const number = /"(?:tag|number)":(\d{4,})/.exec(session.body)?.[1];
      expect(number).toBeDefined();
      for (const q of [`#${number}`, `Wrong#${number}`, 'Wrong#999999999', 'Board ben', 'Board cid', 'Nobody', '#1', '#999999999', 'x', 'Board ann']) answers.push(await search(w, 'ann', q));
      const headers = (r: typeof answers[number]) => Object.keys(r.headers).filter(k => k !== 'date').sort();
      for (const a of answers) {
        expect(a.statusCode).toBe(200);
        expect(a.body).toBe('{"players":[]}');
        expect(headers(a)).toEqual(headers(answers[0]!));
      }
    });

    it('AC-6 needs a session, the CSRF token and a readable body', async () => {
      const w = await world();
      expect((await search(w, undefined, 'Board')).statusCode).toBe(401);
      const { 'x-csrf-token': _csrf, ...bare } = w.headers('ann') as Record<string, string>;
      expect((await w.app.inject({ method: 'POST', url: ROUTES.friendSearch.path, headers: bare, payload: { q: 'Board' } })).statusCode).toBe(403);
      for (const q of [7, null, '', 'a'.repeat(65)]) {
        const res = await search(w, 'ann', q);
        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ error: 'invalid-friend-request' });
      }
      expect((await w.call('POST', ROUTES.friendSearch.path, 'ann', { q: 'Board', extra: 1 })).statusCode).toBe(400);
    });

    it(`AC-6 allows each account ${FRIEND_SEARCHES_PER_MINUTE} searches a minute and ${FRIEND_SEARCHES_PER_HOUR} an hour, apart from its requests`, async () => {
      const w = await world();
      let left = FRIEND_SEARCHES_PER_HOUR;
      for (; left > 0; left -= FRIEND_SEARCHES_PER_MINUTE) {
        for (let i = 0; i < FRIEND_SEARCHES_PER_MINUTE; i++) expect((await search(w, 'ann', 'Nobody')).statusCode).toBe(200);
        const over = await search(w, 'ann', 'Nobody');
        expect(over.statusCode).toBe(429);
        expect(over.headers['retry-after']).toBe('60');
        if (left === FRIEND_SEARCHES_PER_HOUR) {
          expect((await search(w, 'ben', 'Nobody')).statusCode).toBe(200);
          expect((await w.send('ann', 'ben')).statusCode).toBe(200);
        }
        w.advance(60_001);
      }
      expect((await search(w, 'ann', 'Nobody')).statusCode).toBe(429);
    });

    it('counts searches with a player number apart: 10 a minute, 40 an hour, 150 a day, whatever they find', async () => {
      const w = await world(), MINUTE = 60_001, HOUR = 3_600_001;
      const texts = ['#1234', '1234', 'Nobody#1234', '#999999999'];
      let asked = 0;
      const ask = async (n: number) => { for (let i = 0; i < n; i++) expect((await search(w, 'ann', texts[asked++ % texts.length])).statusCode, `search ${asked}`).toBe(200); };
      const refused = async (as = 'ann') => {
        for (const q of texts) {
          const over = await search(w, as, q);
          expect([over.statusCode, over.headers['retry-after'], over.json()]).toEqual([429, '60', { error: 'rate-limit' }]);
        }
      };
      await ask(10); await refused();
      // A name is no number, nor is a text whose digits no player can have; another account has its own count.
      for (const q of ['Nobody', 'Team #1', '#999', '#0123']) expect((await search(w, 'ann', q)).statusCode, q).toBe(200);
      expect((await search(w, 'ben', '#1234')).statusCode).toBe(200);
      for (let i = 0; i < 3; i++) { w.advance(MINUTE); await ask(10); }
      w.advance(MINUTE); await refused();
      for (let hour = 0; hour < 2; hour++) { w.advance(HOUR); for (let i = 0; i < 4; i++) { await ask(10); w.advance(MINUTE); } }
      w.advance(HOUR); await ask(10); w.advance(MINUTE); await ask(10); w.advance(MINUTE); await ask(10); w.advance(MINUTE); await refused();
      w.advance(24 * HOUR); await ask(1);
    });

    it('charges the number budget before the store is asked', async () => {
      const w = await world(), asked: string[] = [];
      w.store.friends.search = async (_id, q) => { asked.push(q); return []; };
      for (let i = 0; i < 11; i++) await search(w, 'ann', '#1234');
      expect(asked).toHaveLength(10);
    });

    it('writes no search text to the request log or the error log, not even when the store fails with it', async () => {
      const lines: string[] = [];
      const error = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { lines.push(a.join(' ')); });
      try {
        const w = await world(line => { lines.push(line); });
        expect((await search(w, 'ann', 'Secretname')).statusCode).toBe(200);
        expect((await search(w, 'ann', 'Secretname'.repeat(9))).statusCode).toBe(400);
        w.store.friends.search = (_id, q) => Promise.reject(new Error(`cannot read ${q}`));
        const failed = await search(w, 'ann', 'Secretname');
        expect(failed.statusCode).toBe(500);
        expect(failed.body).not.toContain('Secretname');
        expect(lines.filter(l => l.includes(ROUTES.friendSearch.path)).length).toBeGreaterThanOrEqual(3);
        expect(lines.filter(l => l.includes('internal-error'))).toHaveLength(1);
        expect(lines.join('\n')).not.toContain('Secretname');
      } finally { error.mockRestore(); }
    });
  });
});
