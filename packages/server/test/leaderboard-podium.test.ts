import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEADERBOARD_TOP, ROUTES, isLeaderboardReply, readLeaderboardReply, routePath, type BoardVisibility, type LeaderboardReply, type PodiumLook, type ProfileLook } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { DEFAULT_LEADERBOARD_CONFIG } from '../src/config';
import { leaderboardReader, type Listed, type LeaderboardStore } from '../src/leaderboard';
import { DeletionPendingError } from '../src/deletion-store';
import { memoryWorld } from '../src/memory-world';
import type { MemoryRatings } from '../src/rating';
import { authDeps, hash, login } from './match-http';
import { testApp } from './test-app';

// The looks of the board's rows (#2936, #3258): who gets one, on which board, from how many reads and for how long.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of closers.splice(0)) await close(); });

const LOOK: ProfileLook = { skin: 'bumps', parts: [], color: 'Orange', ball: 'ball:logo' };
/** The look as a row has it: the podium draws no ball, so the reply names none. */
const SHOWN: PodiumLook = { skin: 'bumps', parts: [], color: 'Orange' };
const NAMES = ['ann', 'ben', 'cid', 'dan', 'eve'] as const;
type Name = typeof NAMES[number];

/** Five players, ann first; Classic by falling and Turbo by rising rating, so each board has a podium of its own. ann is Dutch, the others German. */
async function world(turbo = true) {
  let now = 1_000_000;
  const { store, auth: authStore } = memoryWorld();
  const auth = authDeps(authStore, () => now), reads: string[][] = [];
  const strangerLooks = store.publicProfiles.strangerLooks.bind(store.publicProfiles);
  store.publicProfiles.strangerLooks = ids => { reads.push([...ids]); return strangerLooks(ids); };
  const app = await testApp({ store, ...auth.deps, rankedTurbo: turbo, leaderboard: { ...DEFAULT_LEADERBOARD_CONFIG, countryThreshold: 0, continentThreshold: 0 } } as AppDeps);
  closers.push(() => app.close());
  const seeded = store.ratings as typeof store.ratings & MemoryRatings;
  const seats = {} as Record<Name, { headers: Record<string, string>; id: string; publicId: string; device: string }>;
  const publish = async (name: Name, look: ProfileLook | null = LOOK) => {
    const res = await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: seats[name].headers, payload: { profileId: `prof-${name}`, name, country: name === 'ann' ? 'NL' : 'DE', chosen: false, ...(look ? { look } : {}) } });
    expect(res.statusCode).toBe(200);
  };
  for (const [i, name] of NAMES.entries()) {
    const a = await login(app, store, auth.token, name);
    const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
    seats[name] = { headers: a.headers, id, publicId: '', device: '' };
    seeded.seed(id, { rating: 1500 - 100 * i, games: 12 }, now);
    seeded.seed(id, { rating: 1100 + 100 * i, games: 12 }, now, 'turbo');
    await publish(name);
    seats[name].publicId = (await store.publicProfiles.publicIdOf(id))!;
  }
  const raw = (query = '', headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: ROUTES.leaderboard.path + query, headers });
  const read = async (query = '', headers: Record<string, string> = {}) => { const res = await raw(query, headers); expect(res.statusCode).toBe(200); return res.json<LeaderboardReply>(); };
  const show = async (name: Name, visibility: BoardVisibility) =>
    expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryVisibility.path, headers: seats[name].headers, payload: { visibility } })).statusCode).toBe(200);
  const profile = (name: Name) => app.inject({ method: 'GET', url: ROUTES.publicProfile.path.replace(':publicId', seats[name].publicId) });
  return { app, store, auth: authStore, seats, reads, raw, read, show, publish, profile, now: () => now, advance: (ms: number) => { now += ms; } };
}
const dressed = (board: Pick<LeaderboardReply, 'top'>) => board.top.filter(r => r.look).map(r => r.name);

describe('2936 the looks of the board rows', () => {
  it('every listed row of the asked board has its look (#3258), and the own standing outside `top` has none', async () => {
    const w = await world();
    const classic = await w.read('?country=DE');
    expect(isLeaderboardReply(classic)).toBe(true);
    expect(classic.top).toHaveLength(5);
    expect(dressed(classic)).toEqual([...NAMES]);
    expect(classic.top[0]!.look).toEqual(SHOWN);
    expect(dressed(await w.read('?mode=turbo'))).toEqual(['eve', 'dan', 'cid', 'ben', 'ann']);
    const own = await w.read('', w.seats.ann.headers);
    expect(dressed(own)).toEqual([...NAMES]);
    expect(JSON.stringify([own.me, own.modes])).not.toContain('look');
  });

  it('the boards of the continent and the country dress their own rows', async () => {
    const w = await world();
    const [continent, country] = (await w.read('?country=DE')).regional;
    expect([continent!.scope, dressed(continent!)]).toEqual(['continent', ['ann', 'ben', 'cid', 'dan', 'eve']]);
    expect([country!.scope, dressed(country!)]).toEqual(['country', ['ben', 'cid', 'dan', 'eve']]);
  });

  it('with Turbo switched off the Classic board has the looks too', async () => {
    expect(dressed(await (await world(false)).read())).toEqual([...NAMES]);
  });

  it('gives a look exactly when the public profile shows it to a stranger: public yes; no look, friends, private and deleted no', async () => {
    const w = await world();
    await w.publish('ben', null);
    for (const [name, status] of [['ann', 200], ['ben', 200]] as const) expect((await w.profile(name)).statusCode).toBe(status);
    expect((await w.profile('ben')).json().look).toBeNull();
    const before = await w.read();
    expect(before.top.map(r => [r.name, r.look ?? null])).toEqual([['ann', SHOWN], ['ben', null], ['cid', SHOWN], ['dan', SHOWN], ['eve', SHOWN]]);
    expect('look' in before.top[1]!).toBe(false);

    await w.show('ann', 'friends');
    await w.show('cid', 'private');
    await w.store.boardEntries.deleteAllForAccount(w.seats.dan.id);
    w.advance(30_000);
    expect((await w.profile('ann')).statusCode).toBe(403);
    for (const name of ['cid', 'dan'] as const) expect((await w.profile(name)).statusCode).toBe(404);
    const after = await w.raw('?country=DE');
    expect(after.json<LeaderboardReply>().top.map(r => [r.name, r.look ?? null])).toEqual([['ben', null], ['eve', SHOWN]]);
    for (const name of ['ann', 'cid', 'dan'] as const) expect(after.body).not.toContain(w.seats[name].publicId);
  });

  it('a profile that closes after the ranking keeps its row until the window ends, but no look that was not read before', async () => {
    const w = await world(), good = w.store.publicProfiles.strangerLooks;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The first read of the looks fails, so the ranking stands and no look is kept.
    w.store.publicProfiles.strangerLooks = async () => { throw new Error('down'); };
    expect(dressed(await w.read())).toEqual([]);
    w.store.publicProfiles.strangerLooks = good;
    await w.show('dan', 'private');
    // The rule is read live, not from the ranking: dan keeps the row and gets no look.
    const after = await w.read();
    expect(after.top.map(r => r.name)).toEqual([...NAMES]);
    expect(dressed(after)).toEqual(['ann', 'ben', 'cid', 'eve']);
  });

  it('carries the look and nothing else: no account id, profile id or e-mail', async () => {
    const w = await world();
    const res = await w.raw('?country=DE');
    for (const name of NAMES) for (const secret of [w.seats[name].id, `prof-${name}`, `${name}@example.com`]) expect(res.body, secret).not.toContain(secret);
    expect(Object.keys(res.json().top[0])).toEqual(['rank', 'name', 'country', 'rating', 'games', 'provisional', 'you', 'publicId', 'look']);
    expect(Object.keys(res.json().top[0].look)).toEqual(['skin', 'parts', 'color']);
    expect(res.body).not.toContain('ball:');
  });

  it('reads the looks of all boards of a reply at once, and once per window however many players ask', async () => {
    const w = await world();
    const { ann, ben, cid, dan } = w.seats;
    await w.read('?country=DE');
    expect(w.reads.map(ids => [...ids].sort())).toEqual([[ann, ben, cid, dan, w.seats.eve].map(s => s.publicId).sort()]);
    await w.read('?country=DE'); await w.read(); await w.read('', ann.headers); await w.read('', ben.headers);
    expect(w.reads).toHaveLength(1);
    await w.read('?mode=turbo');
    expect(w.reads).toHaveLength(2);
  });

  it('a changed outfit shows with the next ranking, 30 s at the latest', async () => {
    const w = await world();
    await w.read();
    await w.publish('ann', { ...LOOK, color: 'Blau' });
    w.advance(29_999);
    expect((await w.read()).top[0]!.look).toEqual(SHOWN);
    w.advance(1);
    expect((await w.read()).top[0]!.look).toEqual({ ...SHOWN, color: 'Blau' });
  });

  it('a look read before the profile closes goes with the ranking, with no other change', async () => {
    const w = await world();
    expect(dressed(await w.read())).toEqual([...NAMES]);
    await w.show('ann', 'private');
    w.advance(29_999);
    expect(dressed(await w.read())).toEqual([...NAMES]);
    w.advance(1);
    const res = await w.raw();
    expect(dressed(res.json())).toEqual(['ben', 'cid', 'dan', 'eve']);
    expect(res.body).not.toContain(w.seats.ann.publicId);
  });

  it('an account whose deletion is pending is off the board, look and all', async () => {
    const w = await world(), { id, headers, publicId } = w.seats.ann;
    const proof = { accountId: id, sessionHash: hash(headers.cookie!.split('=')[1]!), now: w.now };
    expect(await w.auth.issueDeletion('delete-ann', proof, w.now() + 1_000_000)).not.toBeNull();
    await expect(w.store.deletions.delete(proof, 'delete-ann', { read: async () => [], append: async () => {} }, { beforePurge: async () => { throw new Error('halt after fence'); } })).rejects.toBeInstanceOf(DeletionPendingError);
    const res = await w.raw();
    expect(dressed(res.json())).toEqual(['ben', 'cid', 'dan', 'eve']);
    expect(res.body).not.toContain(publicId);
  });

  it('a signed-in friend of a friends-only player gets no look of that player on the board', async () => {
    const w = await world(), { ann, ben } = w.seats;
    const post = (url: string, headers: Record<string, string>, payload?: object) => w.app.inject({ method: 'POST', url, headers, ...(payload ? { payload } : {}) });
    expect((await post(ROUTES.friendRequestSend.path, ben.headers, { publicId: ann.publicId })).statusCode).toBeLessThan(300);
    expect((await post(routePath(ROUTES.friendRequestAccept.path, { publicId: ben.publicId }), ann.headers)).statusCode).toBeLessThan(300);
    await w.show('ann', 'friends');
    const url = routePath(ROUTES.publicProfile.path, { publicId: ann.publicId });
    expect((await w.app.inject({ method: 'GET', url, headers: ben.headers })).json().look).toEqual(LOOK);
    const res = await w.raw('', ben.headers);
    expect(dressed(res.json())).toEqual(['ben', 'cid', 'dan', 'eve']);
    expect(res.body).not.toContain(ann.publicId);
  });

  it('a failed read of the looks costs only the looks: the full board without them, one log line, and the next read asks again', async () => {
    const w = await world(), good = w.store.publicProfiles.strangerLooks, log = vi.spyOn(console, 'error').mockImplementation(() => {});
    w.store.publicProfiles.strangerLooks = async () => { throw new Error(`down for ${w.seats.ann.publicId}`); };
    const res = await w.raw('?country=DE');
    expect(res.statusCode).toBe(200);
    expect(res.json<LeaderboardReply>().top.map(r => r.name)).toEqual([...NAMES]);
    expect([res.json(), ...res.json<LeaderboardReply>().regional].flatMap(dressed)).toEqual([]);
    expect(log.mock.calls).toEqual([[JSON.stringify({ event: 'podium-looks-failed', why: 'Error' })]]);
    w.store.publicProfiles.strangerLooks = good;
    expect(dressed(await w.read())).toEqual([...NAMES]);
  });

  it('a read of the looks that hangs holds the board only for its time limit, once per read, and still counts when it ends', async () => {
    const w = await world(), good = w.store.publicProfiles.strangerLooks, log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let end = (): void => {}, asked = 0;
    const gate = new Promise<void>(resolve => { end = resolve; });
    w.store.publicProfiles.strangerLooks = async ids => { asked++; await gate; return good(ids); };
    expect((await w.read()).top.map(r => [r.name, 'look' in r])).toEqual(NAMES.map(n => [n, false]));
    expect(dressed(await w.read())).toEqual([]);
    expect(asked).toBe(1);
    expect(log.mock.calls).toEqual([[JSON.stringify({ event: 'podium-looks-failed', why: 'timeout' })]]);
    end();
    await vi.waitFor(async () => { expect(dressed(await w.read())).toEqual([...NAMES]); });
    expect(asked).toBe(1);
  });
});

describe('3258 the kept answer for guests', () => {
  const NOW = 1_000_000;
  const listed: Listed[] = [{ id: 'a', rating: 1500, games: 12, at: 0, name: 'ann', country: 'DE', lastRankedAt: NOW, publicId: 'annPublicId00000000001' }];
  const readerOf = (strangerLooks: (ids: readonly string[]) => Promise<Map<string, typeof LOOK>>) =>
    leaderboardReader({ listed: async () => listed } as unknown as LeaderboardStore, 30_000, DEFAULT_LEADERBOARD_CONFIG, { strangerLooks });
  const found = async (ids: readonly string[]) => new Map(ids.map(id => [id, LOOK]));
  const guest = async (reader: ReturnType<typeof readerOf>, now = NOW) => reader.dress(await reader.readGuest(now, 'DE'));

  it('is the same one for its country while the ranking lives, and a new one after it', async () => {
    const reader = readerOf(found);
    const first = await guest(reader);
    expect(await guest(reader, NOW + 29_999)).toBe(first);
    expect(await guest(reader, NOW + 30_000)).not.toBe(first);
  });
  it('does not keep an answer whose looks failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let down = true;
    const reader = readerOf(async ids => { if (down) throw new Error('down'); return found(ids); });
    expect((await guest(reader)).top[0]!.look).toBeUndefined();
    down = false;
    expect((await guest(reader)).top[0]!.look).toBeDefined();
  });
  it('does not keep an answer whose looks were late, and takes them once they are there', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let release = (): void => {};
    const reader = readerOf(ids => new Promise(done => { release = () => { void found(ids).then(done); }; }));
    expect((await guest(reader)).top[0]!.look).toBeUndefined();
    release();
    await new Promise(done => setTimeout(done, 0));
    expect((await guest(reader)).top[0]!.look).toBeDefined();
  });
});

describe('3258 the looks of a full reply', () => {
  it(`asks once for every row of three full boards, ${LEADERBOARD_TOP} rows each, and dresses them all`, async () => {
    const now = 1_000_000;
    const listed: Listed[] = ['US', 'FR', 'DE'].flatMap((country, block) => Array.from({ length: LEADERBOARD_TOP + 5 }, (_, i) => {
      const n = block * 1000 + i;
      return { id: `a${n}`, rating: 3000 - n, games: 12, at: 0, name: `p${n}`, country, lastRankedAt: now, publicId: `p${n}`.padEnd(22, 'x') };
    }));
    const reads: number[] = [];
    const reader = leaderboardReader({ listed: async () => listed } as unknown as LeaderboardStore, 30_000, { ...DEFAULT_LEADERBOARD_CONFIG, countryThreshold: 0, continentThreshold: 0 },
      { strangerLooks: async ids => { reads.push(ids.length); return new Map(ids.map(id => [id, LOOK])); } });
    const reply = await reader.dress(await reader.readGuest(now, 'DE'));
    const boards = [reply, ...reply.regional];
    expect(boards.map(b => b.top.length)).toEqual([LEADERBOARD_TOP, LEADERBOARD_TOP, LEADERBOARD_TOP]);
    expect(reads).toEqual([3 * LEADERBOARD_TOP]);
    expect(boards.every(b => b.top.every(r => r.look))).toBe(true);
    expect(isLeaderboardReply(reply)).toBe(true);
  });
});

describe('2936 the client reads a reply with looks', () => {
  const row = { rank: 1, name: 'Nina', country: 'DE', rating: 1000, games: 3, provisional: true, you: false };
  const reply = (...looks: unknown[]) => { const top = looks.map(look => ({ ...row, look })); return { top, me: { state: 'guest' }, asOf: 5, activeDays: 30, regional: [{ scope: 'country', region: 'DE', top, me: { state: 'guest' } }] }; };
  it('takes a row without a look, a look, and one with an item this version does not know', () => {
    expect(isLeaderboardReply({ ...reply(), top: [row] })).toBe(true);
    expect(isLeaderboardReply(reply(SHOWN))).toBe(true);
    expect(isLeaderboardReply(reply({ ...SHOWN, parts: ['hat-from-2030'] }))).toBe(true);
  });
  // The check is the one a client from before #3258 ships: a look was always allowed on any row, and that client draws the first three.
  it('takes a look on a row far below the podium, and rows without one from a server that sends the podium only (#3258)', () => {
    const top = Array.from({ length: 60 }, (_, i) => ({ ...row, rank: i + 1, ...(i < 3 || i === 50 ? { look: SHOWN } : {}) }));
    const read = readLeaderboardReply({ top, me: { state: 'guest' }, asOf: 5, activeDays: 30, regional: [] });
    expect(read!.top).toEqual(top);
  });
  it('drops only the look that is none, on every board', () => {
    for (const bad of [null, '<img>', { ...SHOWN, parts: 'antlers' }, { ...SHOWN, skin: '<b>' }, { parts: [] }]) {
      const read = readLeaderboardReply(reply(SHOWN, bad));
      for (const board of [read!, read!.regional[0]!]) expect(board.top, JSON.stringify(bad)).toEqual([{ ...row, look: SHOWN }, row]);
    }
  });
  it('stays strict about everything else', () => {
    for (const bad of [null, 'x', {}, { ...reply(SHOWN), top: 'x' }, { ...reply(SHOWN), top: [null] }, { ...reply(SHOWN), regional: [null] }, { ...reply(SHOWN), top: [{ ...row, rank: '<b>', look: SHOWN }] }, { ...reply(SHOWN), asOf: -1 }])
      expect(readLeaderboardReply(bad), JSON.stringify(bad)).toBeNull();
  });
});
