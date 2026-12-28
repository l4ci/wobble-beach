import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { RANKED_RULES, ROUTES, isAccountRating, isLeaderboardReply, isPublicProfile, routePath, type LeaderboardReply, type RankedMode, type ServerMsg } from '@wobble/shared';
import * as config from '../src/config';
import type { AppDeps } from '../src/app';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { memoryWorld } from '../src/memory-world';
import type { MemoryRatings, RatingBooker } from '../src/rating';
import { createRooms } from '../src/rooms';
import { accountHarness } from './account-saves-contract';
import { authDeps, login, DECLARED, type Account } from './match-http';
import { rankedTurboContract } from './ranked-turbo-contract';
import { testApp } from './test-app';

rankedTurboContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); }, {
  async rating(f, accountId, mode, rating, games, at) { (f.store.ratings as typeof f.store.ratings & MemoryRatings).seed(accountId, { rating, games }, at, mode); },
  async hold(f, t, at) { (f.store.ratings as typeof f.store.ratings & RatingBooker).hold(t, at); },
  async publicIdOf(f, accountId) { return (f.store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accountId)!; },
});

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const BUILD = 'a'.repeat(12);

async function setup(rankedTurbo?: boolean) {
  let now = 10_000_000;
  let n = 0;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, ...(rankedTurbo === undefined ? {} : { rankedTurbo }), matches: { enabled: true, newId: () => `turbo-ticket-${++n}`, sweepMs: 0 } } as AppDeps);
  await app.ready();
  closers.push(() => app.close());
  const pass = (a: Account, mode?: unknown) => app.inject({ method: 'POST', url: ROUTES.matchRankedPass.path, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ version: CANONICAL_VERSION, declared: DECLARED, ...(mode === undefined ? {} : { mode }) }) });
  /** A socket in the ranked queue with a fresh pass of `a`. */
  const queue = async (a: Account, mode?: RankedMode) => {
    const res = await pass(a, mode);
    expect(res.statusCode).toBe(201);
    const ws: WebSocket = await app.injectWS('/signal');
    const inbox: ServerMsg[] = [], waiting: ((m: ServerMsg) => void)[] = [];
    ws.on('message', raw => { const m = JSON.parse(String(raw)) as ServerMsg; const w = waiting.shift(); if (w) w(m); else inbox.push(m); });
    ws.send(JSON.stringify({ t: 'ranked', build: BUILD, pass: res.json<{ pass: string }>().pass }));
    return { next: () => new Promise<ServerMsg>(resolve => { const m = inbox.shift(); if (m) resolve(m); else waiting.push(resolve); }) };
  };
  const account = (name: string) => login(app, store, auth.token, name);
  /** A signed-in, published account with ratings in the given modes. */
  const player = async (name: string, ratings: Partial<Record<RankedMode, number>>) => {
    const a = await account(name);
    const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
    for (const [mode, rating] of Object.entries(ratings) as [RankedMode, number][]) (store.ratings as typeof store.ratings & MemoryRatings).seed(id, { rating, games: 3 }, now, mode);
    expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name, country: 'NL', chosen: false } })).statusCode).toBe(200);
    return { ...a, publicId: (store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(id)! };
  };
  const get = async (path: string, a?: Account) => (await app.inject({ method: 'GET', url: path, ...(a ? { headers: a.headers } : {}) })).json<Record<string, unknown>>();
  return { pass, queue, account, player, get, advance: (ms: number) => { now += ms; } };
}
/** Both seats' tickets of a host that waits and a guest that joins it. */
async function tickets(host: { next(): Promise<ServerMsg> }, guest: { next(): Promise<ServerMsg> }) {
  expect(await guest.next()).toMatchObject({ t: 'joined', role: 'guest' });
  expect(await host.next()).toMatchObject({ t: 'peer-joined' });
  return [await host.next(), await guest.next()];
}

describe('2926 RANKED_TURBO', () => {
  it('is on only for exactly 1', () => {
    for (const [value, on] of [[undefined, false], ['', false], ['0', false], ['true', false], ['1', true]] as const) expect(config.loadRankedTurbo({ RANKED_TURBO: value }), String(value)).toBe(on);
  });
});

describe('2926 the switch is off (default): ranked as before', () => {
  it('ignores a Turbo wish: the reply names no mode, and the pass pairs with an old game on Classic rules', async () => {
    const r = await setup();
    const [a, b] = [await r.account('off-a'), await r.account('off-b')];
    expect(Object.keys((await r.pass(a, 'turbo')).json())).toEqual(['pass', 'expiresAt']);
    const host = await r.queue(a, 'turbo');
    expect(await host.next()).toMatchObject({ t: 'room' });
    for (const m of await tickets(host, await r.queue(b))) expect(m).toMatchObject({ t: 'ticket', ticket: { rules: RANKED_RULES } });
  });

  it('answers the leaderboard, the rating and the profile without any Turbo field, also when asked for Turbo', async () => {
    const r = await setup(false), a = await r.player('ann', { classic: 1200, turbo: 1500 });
    for (const reader of [a, undefined]) {
      const board = await r.get(`${ROUTES.leaderboard.path}?mode=turbo`, reader);
      expect(Object.keys(board)).toEqual(['top', 'me', 'asOf', 'activeDays', 'regional']);
      expect((board as unknown as LeaderboardReply).top.map(x => x.rating)).toEqual([1200]);
    }
    expect(await r.get(ROUTES.accountRating.path, a)).toEqual({ rating: 1200, games: 3, provisional: true });
    expect(await r.get(routePath(ROUTES.publicProfile.path, { publicId: a.publicId }))).not.toHaveProperty('turbo');
  });
});

describe('2926 the switch is on', () => {
  it('AC-1 repeats the mode in the pass reply; no mode is Classic; an unknown one is refused', async () => {
    const r = await setup(true), a = await r.account('pass-a');
    expect((await r.pass(a)).json()).toMatchObject({ mode: 'classic' });
    expect((await r.pass(a, 'classic')).json()).toMatchObject({ mode: 'classic' });
    expect((await r.pass(a, 'turbo')).json()).toMatchObject({ mode: 'turbo' });
    const bad = await r.pass(a, 'blitz');
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid-pass-request' });
  });

  it('AC-1 pairs only players of the same mode, and the ticket carries the rules of that mode', async () => {
    const r = await setup(true);
    const classic = await r.queue(await r.account('q-classic'));
    expect(await classic.next()).toMatchObject({ t: 'room' });
    const turbo = await r.queue(await r.account('q-turbo'), 'turbo');
    expect(await turbo.next()).toMatchObject({ t: 'room' });
    for (const m of await tickets(turbo, await r.queue(await r.account('q-turbo-2'), 'turbo'))) expect(m).toMatchObject({ t: 'ticket', ticket: { rules: { ...RANKED_RULES, turbo: true } } });
    for (const m of await tickets(classic, await r.queue(await r.account('q-classic-2'), 'classic'))) expect(m).toMatchObject({ t: 'ticket', ticket: { rules: RANKED_RULES } });
  });

  it('tells the live list the mode of the pass that opened the room', () => {
    const seen: (string | undefined)[] = [], member = () => ({ send() {} });
    const rooms = createRooms({ now: () => 0, idleMs: 1000, onRoom: (_code, room) => { if (room?.guest) seen.push(room.mode); } });
    rooms.ranked(member(), BUILD, 'a', undefined, 'turbo'); rooms.ranked(member(), BUILD, 'b', undefined, 'turbo');
    rooms.ranked(member(), BUILD, 'c'); rooms.ranked(member(), BUILD, 'd');
    expect(seen).toEqual(['turbo', 'classic']);
  });

  it('lets one account wait in one queue only', async () => {
    const r = await setup(true), a = await r.account('one-queue');
    expect(await (await r.queue(a, 'turbo')).next()).toMatchObject({ t: 'room' });
    expect(await (await r.queue(a, 'classic')).next()).toEqual({ t: 'error', code: 'queue-full' });
  });

  it('AC-4 serves the board of the asked mode with the own position in both; Classic without a mode', async () => {
    const r = await setup(true), a = await r.player('ann', { classic: 1200, turbo: 990 });
    await r.player('ben', { classic: 1100, turbo: 1010 });
    const own = (rank: number, rating: number) => ({ state: 'listed', row: expect.objectContaining({ rank, rating, you: true }) as unknown });
    for (const [query, mode, names] of [['', 'classic', ['ann', 'ben']], ['?mode=classic', 'classic', ['ann', 'ben']], ['?mode=turbo', 'turbo', ['ben', 'ann']], ['?mode=blitz', 'classic', ['ann', 'ben']]] as const) {
      const body = await r.get(ROUTES.leaderboard.path + query, a);
      expect(isLeaderboardReply(body), query).toBe(true);
      expect(body, query).toMatchObject({ mode, modes: { classic: own(1, 1200), turbo: own(2, 990) } });
      expect((body as unknown as LeaderboardReply).top.map(x => x.name), query).toEqual(names);
    }
    const guest = await r.get(`${ROUTES.leaderboard.path}?mode=turbo`);
    expect(guest).toMatchObject({ mode: 'turbo', me: { state: 'guest' }, modes: { classic: { state: 'guest' }, turbo: { state: 'guest' } } });
    expect((guest as unknown as LeaderboardReply).top.map(x => [x.name, x.you])).toEqual([['ben', false], ['ann', false]]);
  });

  it('AC-5 adds the Turbo rating beside the Classic one to the own rating and the public profile', async () => {
    const r = await setup(true), a = await r.player('ann', { classic: 1200, turbo: 990 }), b = await r.player('ben', { classic: 1100 });
    const rating = await r.get(ROUTES.accountRating.path, a);
    expect(isAccountRating(rating)).toBe(true);
    expect(rating).toEqual({ rating: 1200, games: 3, provisional: true, turbo: { rating: 990, games: 3, provisional: true } });
    expect(await r.get(ROUTES.accountRating.path, b)).toEqual({ rating: 1100, games: 3, provisional: true, turbo: { rating: null } });
    const profile = await r.get(routePath(ROUTES.publicProfile.path, { publicId: a.publicId }));
    expect(isPublicProfile(profile)).toBe(true);
    expect(profile).toMatchObject({ rating: 1200, rank: 1, turbo: { rating: 990, provisional: true, rank: 1 } });
    expect(await r.get(routePath(ROUTES.publicProfile.path, { publicId: b.publicId }))).toMatchObject({ rating: 1100, rank: 2, turbo: { rating: null, provisional: false, rank: null } });
  });

  it('the guards refuse a malformed Turbo part, because the client renders its numbers', () => {
    expect(isAccountRating({ rating: null, turbo: { rating: '<b>', games: 1, provisional: true } })).toBe(false);
    const board = { top: [], me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [] };
    expect(isLeaderboardReply({ ...board, mode: 'turbo', modes: { classic: { state: 'unrated' }, turbo: { state: 'unrated' } } })).toBe(true);
    for (const bad of [{ mode: 'blitz' }, { modes: { classic: { state: 'unrated' } } }, { modes: { classic: { state: 'unrated' }, turbo: { state: 'gone' } } }]) expect(isLeaderboardReply({ ...board, ...bad }), JSON.stringify(bad)).toBe(false);
  });
});

describe('2926 the hint that somebody waits in the other mode', () => {
  /** A queue whose clock the test moves; `told` is what each player heard about the other queue, in order. */
  function queues() {
    let now = 0;
    const rooms = createRooms({ now: () => now, idleMs: 300_000 });
    const wait = (account: string, mode: RankedMode, build = BUILD) => {
      const told: boolean[] = [], member = { send: (m: ServerMsg) => { if (m.t === 'ranked-other') told.push(m.waiting); } };
      rooms.ranked(member, build, account, undefined, mode);
      return { told, leave: () => { rooms.leave(member); } };
    };
    /** Moves to `at` second by second, as the server's timer does. */
    const until = (at: number) => { for (; now < at; now += 1000) rooms.hintOtherMode(); rooms.hintOtherMode(); };
    return { wait, until };
  }

  it.each([['classic', 'turbo'], ['turbo', 'classic']] as const)('tells the longer waiting %s player after 10 s, and 20 s later the other one instead', (first, second) => {
    const q = queues(), long = q.wait('long', first);
    q.until(4_000);
    const short = q.wait('short', second);
    q.until(9_000);
    expect([long.told, short.told]).toEqual([[], []]);
    q.until(10_000);
    expect([long.told, short.told]).toEqual([[true], []]);
    q.until(29_000);
    expect([long.told, short.told]).toEqual([[true], []]);
    q.until(30_000);
    expect([long.told, short.told]).toEqual([[true, false], [true]]);
    q.until(120_000);
    expect([long.told, short.told]).toEqual([[true, false], [true]]);
  });

  it('counts the 20 s from the moment both wait, when the second player comes late', () => {
    const q = queues(), long = q.wait('long', 'turbo');
    q.until(50_000);
    expect(long.told).toEqual([]);
    const short = q.wait('short', 'classic');
    q.until(69_000);
    expect([long.told, short.told]).toEqual([[true], []]);
    q.until(70_000);
    expect([long.told, short.told]).toEqual([[true, false], [true]]);
  });

  it('takes the hint back when the other player leaves or finds an opponent', () => {
    for (const end of ['leaves', 'pairs']) {
      const q = queues(), long = q.wait('long', 'turbo');
      q.until(1_000);
      const other = q.wait('other', 'classic');
      q.until(10_000);
      expect(long.told, end).toEqual([true]);
      if (end === 'leaves') other.leave(); else q.wait('opponent', 'classic');
      q.until(11_000);
      expect(long.told, end).toEqual([true, false]);
    }
  });

  it('says nothing more to a hinted player who was paired, and the other one waits on without a hint', () => {
    const q = queues(), long = q.wait('long', 'turbo');
    q.until(1_000);
    const other = q.wait('other', 'classic');
    q.until(10_000);
    expect(long.told).toEqual([true]);
    q.wait('opponent', 'turbo');
    q.until(60_000);
    expect([long.told, other.told]).toEqual([[true], []]);
  });

  it('says nothing about a player on another build, and nothing to a player alone', () => {
    const q = queues(), a = q.wait('a', 'turbo'), b = q.wait('b', 'classic', 'b'.repeat(12));
    q.until(60_000);
    expect([a.told, b.told]).toEqual([[], []]);
  });

  it('reaches the waiting game over its socket', async () => {
    const r = await setup(true), turbo = await r.queue(await r.account('hint-turbo'), 'turbo');
    expect(await turbo.next()).toMatchObject({ t: 'room' });
    r.advance(1_000);
    const classic = await r.queue(await r.account('hint-classic'), 'classic');
    expect(await classic.next()).toMatchObject({ t: 'room' });
    r.advance(9_000);
    expect(await turbo.next()).toEqual({ t: 'ranked-other', waiting: true });
    r.advance(20_000);
    expect(await turbo.next()).toEqual({ t: 'ranked-other', waiting: false });
    expect(await classic.next()).toEqual({ t: 'ranked-other', waiting: true });
  });
});
