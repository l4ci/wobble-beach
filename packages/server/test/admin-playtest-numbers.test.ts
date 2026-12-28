import { isAdminPlaytestNumbers, isPlaytestState, type PlaytestVoteMessage } from '@wobble/shared/protocol';
import { MOVES_STANDARD } from '@wobble/shared/match';
import type { AdminPlaytestNumbers } from '@wobble/shared';
import { expect, it } from 'vitest';
import { memoryPlaytestSetStore } from '../src/playtest-sets';
import { memoryPlaytestStore } from '../src/playtest-store';
import { adminFixture, CSRF } from './admin-http';

const START = Date.UTC(2026, 11, 28), URL = '/admin/playtest/numbers', ORIGIN = 'https://wobble-beach.gg';
const OTHER = { ...MOVES_STANDARD, spikePower: 1.4 }, THIRD = { ...MOVES_STANDARD, diveTicks: 30 };
async function make() {
  const store = memoryPlaytestStore(), sets = memoryPlaytestSetStore(MOVES_STANDARD);
  const f = await adminFixture(START, { playtest: { store, sets, setMatches: () => Promise.resolve([]), perMinute: 100 } });
  const admin = await f.signIn('admin@example.test', true), player = await f.signIn('player@example.test');
  const headers = (cookie: string) => ({ origin: ORIGIN, cookie, 'x-csrf-token': CSRF });
  return { ...f, store, sets, admin, player, headers,
    read: (cookie = admin.cookie) => f.app.inject({ method: 'GET', url: URL, headers: { cookie } }),
    save: (payload: object, h: Record<string, string> = headers(admin.cookie)) => f.app.inject({ method: 'PUT', url: URL, headers: h, payload }),
    state: async () => (await f.app.inject({ method: 'GET', url: '/playtest' })).json<{ set?: { no: number; numbers: object } }>(),
    vote: (payload: Partial<PlaytestVoteMessage>) => f.app.inject({ method: 'POST', url: '/playtest/votes', payload: { id: '00000000-0000-4000-8000-000000000001', device: 'touch', mode: 'bot', votes: { crouch: 'up' }, comment: '', ...payload } }) };
}

it('3065 AC-1 an admin reads, changes and resets the numbers, and the page names who did it and when', async () => {
  const f = await make(), first = await f.read();
  expect([first.statusCode, first.headers['cache-control'], isAdminPlaytestNumbers(first.json())]).toEqual([200, 'no-store', true]);
  expect(first.json()).toMatchObject({ active: { no: 1, numbers: MOVES_STANDARD }, log: [] });
  f.at(START + 5000);
  const saved = await f.save({ numbers: OTHER, from: 1 });
  expect([saved.statusCode, isAdminPlaytestNumbers(saved.json())]).toEqual([200, true]);
  expect(saved.json()).toMatchObject({ active: { no: 2, numbers: OTHER }, log: [{ set: 2, numbers: OTHER, at: new Date(START + 5000).toISOString(), accountId: f.admin.accountId, name: null }] });
  expect((await f.save({ numbers: MOVES_STANDARD, from: 2 })).json<AdminPlaytestNumbers>().active.no).toBe(1);
  await f.app.close();
});
it('3065 AC-1 refuses everybody else, and a change without the token or from another origin', async () => {
  const f = await make(), body = { numbers: OTHER, from: 1 }, good = f.headers(f.admin.cookie);
  expect((await f.app.inject({ method: 'GET', url: URL })).statusCode).toBe(401);
  expect((await f.read(f.player.cookie)).statusCode).toBe(403);
  expect((await f.save(body, { origin: ORIGIN, 'x-csrf-token': CSRF })).statusCode).toBe(401);
  expect((await f.save(body, f.headers(f.player.cookie))).statusCode).toBe(403);
  expect((await f.save(body, { ...good, 'x-csrf-token': 'wrong' })).statusCode).toBe(403);
  expect((await f.save(body, { origin: ORIGIN, cookie: f.admin.cookie })).statusCode).toBe(403);
  expect((await f.save(body, { ...good, origin: 'https://evil.example' })).statusCode).toBe(403);
  expect((await f.sets.active()).no).toBe(1);
  await f.app.close();
});
it('3065 AC-2 refuses numbers out of range, missing, extra or of another kind, and stores nothing', async () => {
  const f = await make(), { spikePower: _gone, ...missing } = MOVES_STANDARD;
  for (const numbers of [{ ...OTHER, spikePower: 2.01 }, { ...OTHER, diveTicks: 11 }, { ...OTHER, diveTicks: 20.5 }, { ...OTHER, spikePower: '1.4' }, { ...OTHER, spikePower: null }, { ...OTHER, extra: 1 }, missing, { ...OTHER, v: 3 }, 1, null, [], undefined])
    expect((await f.save({ numbers, from: 1 })).statusCode, JSON.stringify(numbers)).toBe(400);
  for (const body of [{ numbers: OTHER }, { numbers: OTHER, from: 0 }, { numbers: OTHER, from: '1' }, { numbers: OTHER, from: 1, more: 1 }]) expect((await f.save(body)).statusCode, JSON.stringify(body)).toBe(400);
  expect(await f.sets.find(OTHER)).toBeNull(); expect((await f.sets.active()).no).toBe(1);
  await f.app.close();
});
it('3065 answers 409 when another admin saved in between, and changes nothing', async () => {
  const f = await make(); await f.save({ numbers: OTHER, from: 1 });
  const late = await f.save({ numbers: THIRD, from: 1 });
  expect([late.statusCode, late.json()]).toEqual([409, { error: 'numbers-changed' }]);
  expect((await f.sets.active()).no).toBe(2);
  await f.app.close();
});
it('3065 takes 30 changes an hour from an admin', async () => {
  const f = await make(), codes: number[] = [];
  for (let i = 0; i < 31; i++) codes.push((await f.save({ numbers: i % 2 ? MOVES_STANDARD : OTHER, from: i % 2 ? 2 : 1 })).statusCode);
  expect([codes.filter(c => c === 200).length, codes.at(-1)]).toEqual([30, 429]);
  await f.app.close();
});
it('3065 AC-3 tells every player the active set at once after a change', async () => {
  const f = await make();
  expect(isPlaytestState(await f.state())).toBe(true);
  expect(await f.state()).toMatchObject({ votes: true, set: { no: 1, numbers: MOVES_STANDARD } });
  await f.save({ numbers: OTHER, from: 1 });
  expect((await f.state()).set).toEqual({ no: 2, numbers: OTHER });
  await f.app.close();
});
it('3065 says that the set is unknown when the sets cannot be read, and still takes votes', async () => {
  const f = await make(); f.sets.active = () => Promise.reject(new Error('down'));
  expect(await f.state()).toEqual({ votes: true, online: true, set: null });
  expect((await f.vote({})).statusCode).toBe(204);
  await f.app.close();
});
it('3065 AC-8 counts votes and matches per set, and a device once in all sets', async () => {
  const g = await make(); await g.save({ numbers: OTHER, from: 1 });
  expect((await g.vote({})).statusCode).toBe(204);
  g.at(START + 1); expect((await g.vote({ set: 1, votes: { crouch: 'down' }, comment: 'first' })).statusCode).toBe(204);
  g.at(START + 2); expect((await g.vote({ set: 2, votes: { spike: 'up' }, comment: 'second' })).statusCode).toBe(204);
  expect((await g.vote({ set: 9 })).statusCode).toBe(400);
  const none = { up: 0, down: 0 };
  expect((await g.read()).json<AdminPlaytestNumbers>().sets).toEqual([
    { set: 2, players: 1, moves: { crouch: none, spike: { up: 1, down: 0 }, dive: none }, matches: { bot: 0, online: 0 } },
    { set: 1, players: 1, moves: { crouch: { up: 0, down: 1 }, spike: none, dive: none }, matches: { bot: 0, online: 0 } },
    { set: null, players: 1, moves: { crouch: { up: 1, down: 0 }, spike: none, dive: none }, matches: { bot: 0, online: 0 } },
  ]);
  const page = async (query = '') => (await g.app.inject({ method: 'GET', url: `/admin/playtest${query}`, headers: { cookie: g.admin.cookie } })).json<{ players: number; moves: { crouch: object }; comments: { set: number | null; comment: string }[] }>();
  expect(await page()).toMatchObject({ players: 1, moves: { crouch: none }, comments: [{ set: 2, comment: 'second' }, { set: 1, comment: 'first' }] });
  expect(await page('?set=1')).toMatchObject({ players: 1, moves: { crouch: { up: 0, down: 1 } }, comments: [{ set: 1 }] });
  expect(await page('?set=0')).toMatchObject({ players: 1, moves: { crouch: { up: 1, down: 0 } }, comments: [] });
  expect((await g.app.inject({ method: 'GET', url: '/admin/playtest?set=x', headers: { cookie: g.admin.cookie } })).statusCode).toBe(400);
  await g.app.close();
});
