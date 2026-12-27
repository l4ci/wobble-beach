import { afterEach, describe, expect, it } from 'vitest';
import { LEADERBOARD_PODIUM, ROUTES, isLeaderboardReply, type BoardVisibility, type LeaderboardReply, type ProfileLook } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { DEFAULT_LEADERBOARD_CONFIG } from '../src/config';
import { memoryWorld } from '../src/memory-world';
import type { MemoryRatings } from '../src/rating';
import { authDeps, login } from './match-http';
import { testApp } from './test-app';

// The looks of the podium places (#2936): who gets one, on which board, from how many reads and for how long.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const LOOK: ProfileLook = { skin: 'bumps', parts: [], color: 'Orange', ball: 'ball:logo' };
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
  return { app, store, seats, reads, raw, read, show, publish, profile, advance: (ms: number) => { now += ms; } };
}
const dressed = (board: Pick<LeaderboardReply, 'top'>) => board.top.filter(r => r.look).map(r => r.name);

describe('2936 the looks of the podium places', () => {
  it('the first three of the asked board have their look, nobody below them, and the own row outside `top` has none', async () => {
    const w = await world();
    const classic = await w.read('?country=DE');
    expect(isLeaderboardReply(classic)).toBe(true);
    expect(classic.top).toHaveLength(5);
    expect(dressed(classic)).toEqual(['ann', 'ben', 'cid']);
    expect(classic.top[0]!.look).toEqual(LOOK);
    expect(LEADERBOARD_PODIUM).toBe(3);
    expect(dressed(await w.read('?mode=turbo'))).toEqual(['eve', 'dan', 'cid']);
    const own = await w.read('', w.seats.ann.headers);
    expect(dressed(own)).toEqual(['ann', 'ben', 'cid']);
    expect(JSON.stringify([own.me, own.modes])).not.toContain('look');
  });

  it('the boards of the continent and the country dress their own first three', async () => {
    const w = await world();
    const [continent, country] = (await w.read('?country=DE')).regional;
    expect([continent!.scope, dressed(continent!)]).toEqual(['continent', ['ann', 'ben', 'cid']]);
    expect([country!.scope, dressed(country!)]).toEqual(['country', ['ben', 'cid', 'dan']]);
  });

  it('with Turbo switched off the Classic board has the looks too', async () => {
    expect(dressed(await (await world(false)).read())).toEqual(['ann', 'ben', 'cid']);
  });

  it('gives a look exactly when the public profile shows it to a stranger: public yes; no look, friends, private and deleted no', async () => {
    const w = await world();
    await w.publish('ben', null);
    for (const [name, status] of [['ann', 200], ['ben', 200]] as const) expect((await w.profile(name)).statusCode).toBe(status);
    expect((await w.profile('ben')).json().look).toBeNull();
    const before = await w.read();
    expect(before.top.map(r => [r.name, r.look ?? null])).toEqual([['ann', LOOK], ['ben', null], ['cid', LOOK], ['dan', null], ['eve', null]]);
    expect('look' in before.top[1]!).toBe(false);

    await w.show('ann', 'friends');
    await w.show('cid', 'private');
    await w.store.boardEntries.deleteAllForAccount(w.seats.dan.id);
    w.advance(30_000);
    expect((await w.profile('ann')).statusCode).toBe(403);
    for (const name of ['cid', 'dan'] as const) expect((await w.profile(name)).statusCode).toBe(404);
    const after = await w.raw('?country=DE');
    expect(after.json<LeaderboardReply>().top.map(r => [r.name, r.look ?? null])).toEqual([['ben', null], ['eve', LOOK]]);
    for (const name of ['ann', 'cid', 'dan'] as const) expect(after.body).not.toContain(w.seats[name].publicId);
  });

  it('a profile that closes after the ranking keeps its row until the window ends, but no look that was not read before', async () => {
    const w = await world();
    expect(dressed(await w.read())).toEqual(['ann', 'ben', 'cid']);
    await w.show('dan', 'private');
    // The German board asks for dan only now: the rule is read live, not from the ranking.
    expect(dressed((await w.read('?country=DE')).regional[1]!)).toEqual(['ben', 'cid']);
  });

  it('carries the look and nothing else: no account id, profile id or e-mail', async () => {
    const w = await world();
    const res = await w.raw('?country=DE');
    for (const name of NAMES) for (const secret of [w.seats[name].id, `prof-${name}`, `${name}@example.com`]) expect(res.body, secret).not.toContain(secret);
    expect(Object.keys(res.json().top[0])).toEqual(['rank', 'name', 'country', 'rating', 'games', 'provisional', 'you', 'publicId', 'look']);
    expect(Object.keys(res.json().top[0].look)).toEqual(['skin', 'parts', 'color', 'ball']);
  });

  it('reads the looks of all boards of a reply at once, and once per window however many players ask', async () => {
    const w = await world();
    const { ann, ben, cid, dan } = w.seats;
    await w.read('?country=DE');
    expect(w.reads.map(ids => [...ids].sort())).toEqual([[ann, ben, cid, dan].map(s => s.publicId).sort()]);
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
    expect((await w.read()).top[0]!.look).toEqual(LOOK);
    w.advance(1);
    expect((await w.read()).top[0]!.look).toEqual({ ...LOOK, color: 'Blau' });
  });

  it('a failed read of the looks is not kept', async () => {
    const w = await world(), good = w.store.publicProfiles.strangerLooks;
    w.store.publicProfiles.strangerLooks = async () => { throw new Error('down'); };
    expect((await w.raw()).statusCode).toBeGreaterThanOrEqual(500);
    w.store.publicProfiles.strangerLooks = good;
    expect(dressed(await w.read())).toEqual(['ann', 'ben', 'cid']);
  });
});

describe('2936 isLeaderboardReply with looks', () => {
  const row = { rank: 1, name: 'Nina', country: 'DE', rating: 1000, games: 3, provisional: true, you: false };
  const reply = (look: unknown) => ({ top: [{ ...row, look }], me: { state: 'guest' }, asOf: 5, activeDays: 30, regional: [] });
  it('takes a row without a look, a look, and one with an item this version does not know', () => {
    expect(isLeaderboardReply({ ...reply(null), top: [row] })).toBe(true);
    expect(isLeaderboardReply(reply(LOOK))).toBe(true);
    expect(isLeaderboardReply(reply({ ...LOOK, parts: ['hat-from-2030'] }))).toBe(true);
  });
  it('refuses a look that is none', () => {
    for (const bad of ['<img>', { ...LOOK, parts: 'antlers' }, { ...LOOK, skin: '<b>' }, { parts: [] }]) expect(isLeaderboardReply(reply(bad)), JSON.stringify(bad)).toBe(false);
  });
});
