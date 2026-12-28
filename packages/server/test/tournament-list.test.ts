import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { CUSTOM_DEFAULT, ROUTES, encodeChallengeRules, parseTourClientMsg, parseTourServerMsg, readTourRooms, routePath, type TourPass, type TourRoomRow, type TourRoomsReply, type TourServerMsg } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { memoryWorld } from '../src/memory-world';
import { authDeps, login, type Account } from './match-http';
import { testApp } from './test-app';

// The list of tournament rooms (#2892 AC-2, AC-3): who sees which room, and what a stranger learns from it.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const look = (name: string) => ({ name, country: 'FR', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: ['crown'] } });
type Of<T extends TourServerMsg['t']> = Extract<TourServerMsg, { t: T }>;

async function until(check: () => boolean, why = ''): Promise<void> {
  for (let i = 0; i < 400 && !check(); i++) await new Promise(r => setTimeout(r, 5));
  expect(check(), why).toBe(true);
}

/** ann, ben and cid have a profile on the server; ann and ben are friends. `bare` is signed in without a profile, nobody is a guest. */
async function world(limits: AppDeps['tournamentRooms'] = {}) {
  let now = 1_000_000;
  const { store, auth: authStore } = memoryWorld(() => now), auth = authDeps(authStore, () => now);
  const app: FastifyInstance = await testApp({ store, ...auth.deps, now: () => now, tournamentRooms: limits } as Partial<AppDeps>);
  await app.ready();
  closers.push(() => app.close());
  const who: Record<string, Account> = {}, ids: Record<string, string> = {}, accounts: Record<string, string> = {};
  for (const name of ['ann', 'ben', 'cid', 'bare']) {
    const a = who[name] = await login(app, store, auth.token, name);
    accounts[name] = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
    if (name === 'bare') continue;
    await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Server ${name}`, country: 'DE', chosen: false } });
    ids[name] = (store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accounts[name]!)!;
  }
  const headers = (as?: string) => (as ? who[as]!.headers : {});
  await app.inject({ method: 'POST', url: ROUTES.friendRequestSend.path, headers: headers('ann'), payload: { publicId: ids.ben } });
  expect((await app.inject({ method: 'POST', url: routePath(ROUTES.friendRequestAccept.path, { publicId: ids.ann! }), headers: headers('ben') })).statusCode).toBe(204);
  async function page(first: object, as?: string) {
    const pass = (await app.inject({ method: 'POST', url: ROUTES.tournamentPass.path, headers: headers(as) })).json<TourPass>().pass;
    const ws = await app.injectWS('/tournament'), inbox: TourServerMsg[] = [];
    ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as TourServerMsg); });
    const last = <T extends TourServerMsg['t']>(t: T): Of<T> | undefined => inbox.filter((m): m is Of<T> => m.t === t).at(-1);
    const send = (m: object): void => { ws.send(JSON.stringify(m)); };
    send({ pass, look: look(`Device ${as ?? 'guest'}`), ...first });
    await until(() => !!last('room') || !!last('end'));
    return { last, send, drop: () => { ws.terminate(); }, token: last('joined')?.token ?? '' };
  }
  const open = (as: string | undefined, over: object = {}) => page({ t: 'create', places: 4, rules: RULES, ...over }, as);
  const join = (room: string, as?: string) => page({ t: 'join', room }, as);
  const read = async (as?: string): Promise<TourRoomRow[]> => {
    const r = await app.inject({ method: 'GET', url: '/tournament/rooms', headers: headers(as) });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    return r.json<TourRoomsReply>().rooms;
  };
  /** The tokens each of them reads. */
  const seen = async () => Object.fromEntries(await Promise.all([undefined, 'ann', 'ben', 'cid'].map(async as => [as ?? 'guest', (await read(as)).map(r => r.room)])));
  return { app, ids, accounts, headers, open, join, read, seen };
}

describe('the list of rooms', () => {
  it('shows a public room to everybody, with the name of the server and exactly the agreed fields', async () => {
    const w = await world(), host = await w.open('ann', { open: true });
    await w.join(host.token);
    const row = { room: host.token, look: { ...look('Server ann'), country: 'DE' }, friend: false, open: true, places: 4, taken: 2, rules: RULES };
    expect(await w.read()).toStrictEqual([row]);
    expect(await w.read('cid')).toStrictEqual([row]);
    expect(await w.read('ben')).toStrictEqual([{ ...row, friend: true }]);
    const text = JSON.stringify(await w.read('ben'));
    for (const secret of [...Object.values(w.ids), ...Object.values(w.accounts), 'Device', host.last('joined')!.seat, host.last('joined')!.code]) expect(text).not.toContain(secret);
    expect(readTourRooms({ rooms: [row] })).toEqual([row]);
  });
  it('gives the token of a private room to friends of its host only', async () => {
    const w = await world(), host = await w.open('ann');
    expect(await w.seen()).toEqual({ guest: [], ann: [], ben: [host.token], cid: [] });
    expect(await w.read('ben')).toMatchObject([{ friend: true, open: false }]);
  });
  it('asks the store at each read: a friendship that ended closes the private room, not the public one', async () => {
    const w = await world(), host = await w.open('ann');
    expect(await w.read('ben')).toHaveLength(1);
    expect((await w.app.inject({ method: 'DELETE', url: routePath(ROUTES.friendRemove.path, { publicId: w.ids.ann! }), headers: w.headers('ben') })).statusCode).toBe(204);
    expect(await w.read('ben')).toEqual([]);
    host.send({ t: 'settings', places: 4, rules: RULES, open: true });
    await until(() => host.last('room')!.open === true);
    expect(await w.read('ben')).toMatchObject([{ friend: false, open: true }]);
  });
  it('hides a private room of a host who hides the online status', async () => {
    const w = await world(); await w.open('ann');
    const show = (showStatus: boolean) => w.app.inject({ method: 'PUT', url: ROUTES.presenceSettings.path, headers: w.headers('ann'), payload: { showStatus } });
    expect(await w.read('ben')).toHaveLength(1);
    expect((await show(false)).statusCode).toBe(204);
    expect(await w.read('ben')).toEqual([]);
  });
  it('follows the host: the friends of the player who is host now see the private room', async () => {
    const w = await world(), host = await w.open('ann'), next = await w.join(host.token, 'cid');
    expect((await w.read('ben')).map(r => r.look.name)).toEqual(['Server ann']);
    host.send({ t: 'leave' });
    await until(() => next.last('room')!.players.length === 1);
    expect(await w.seen()).toEqual({ guest: [], ann: [], ben: [], cid: [] });
  });
  it('makes a public room private when another player becomes its host, who may choose public again', async () => {
    const w = await world(), host = await w.open('ann', { open: true }), next = await w.join(host.token, 'cid');
    expect((await w.read()).map(r => r.look.name)).toEqual(['Server ann']);
    host.send({ t: 'leave' });
    await until(() => next.last('room')!.players.length === 1);
    expect(next.last('room')!.open).toBeUndefined();
    expect(await w.seen()).toEqual({ guest: [], ann: [], ben: [], cid: [] });
    next.send({ t: 'settings', places: 4, rules: RULES, open: true });
    await until(() => next.last('room')!.open === true);
    expect((await w.read()).map(r => r.look.name)).toEqual(['Server cid']);
  });
  it('lists a room only while its host is connected', async () => {
    const w = await world(), host = await w.open('ann', { open: true }), other = await w.join(host.token, 'cid');
    host.drop();
    await until(() => other.last('room')!.players.some(p => !p.on));
    expect(await w.read()).toEqual([]);
    await w.join(host.token, 'ann');
    expect((await w.read()).map(r => r.room)).toEqual([host.token]);
  });
  it('keeps the old place of a player whom another room refuses, and frees it once one takes the player', async () => {
    const w = await world(), old = await w.open('ann', { open: true }), full = await w.open('ben', { open: true });
    for (const as of ['cid', 'bare', undefined]) await w.join(full.token, as);
    expect((await w.join(full.token, 'ann')).last('end')!.reason).toBe('full');
    expect((await w.read()).map(r => r.room).sort()).toEqual([old.token, full.token].sort());
    const next = await w.open('ann', { open: true });
    expect((await w.read()).map(r => r.room).sort()).toEqual([next.token, full.token].sort());
  });
  it('never lists a room whose host is a guest or has no profile on the server', async () => {
    const w = await world(), host = await w.open('ann', { open: true }), guest = await w.join(host.token);
    expect(await w.read()).toHaveLength(1);
    host.send({ t: 'leave' });
    await until(() => guest.last('room')!.players.length === 1);
    await w.open('bare', { open: true });
    expect(await w.seen()).toEqual({ guest: [], ann: [], ben: [], cid: [] });
  });
  it('lists a full room, and none that has started', async () => {
    const w = await world(), host = await w.open('ann', { open: true });
    for (let i = 0; i < 3; i++) await w.join(host.token);
    expect(await w.read()).toMatchObject([{ places: 4, taken: 4 }]);
    host.send({ t: 'start' });
    await until(() => !!host.last('bracket'));
    expect(await w.read()).toEqual([]);
  });
  it('lets the host change the room until the start, and private is what a message without the field says', async () => {
    const w = await world(), host = await w.open('ann', { open: true });
    expect(host.last('room')?.open).toBe(true);
    host.send({ t: 'settings', places: 8, rules: RULES });
    await until(() => host.last('room')!.places === 8);
    expect(host.last('room')).not.toHaveProperty('open');
    expect(await w.read()).toEqual([]);
  });
  it('holds the reads of one address to their bound', async () => {
    const w = await world({ listsPerMinute: 2 }); await w.read(); await w.read();
    expect((await w.app.inject({ method: 'GET', url: '/tournament/rooms' })).statusCode).toBe(429);
  });
});

describe('the field `open` between builds', () => {
  const settings = { t: 'settings', places: 4, rules: RULES }, room = { t: 'room', host: 1, places: 4, rules: RULES, players: [{ id: 1, guest: false, on: true, look: look('Ann') }] };
  it('is read from a client, and a message without it stays valid', () => {
    expect(parseTourClientMsg(JSON.stringify({ ...settings, open: true }))).toEqual({ ...settings, open: true });
    expect(parseTourClientMsg(JSON.stringify(settings))).toEqual(settings);
    expect(parseTourClientMsg(JSON.stringify({ ...settings, open: 1 }))).toBeNull();
  });
  it('comes to the client only when it is true; a field nobody knows costs no `room` message, as in every build before', () => {
    expect(parseTourServerMsg(JSON.stringify({ ...room, open: true }))).toEqual({ ...room, open: true });
    expect(parseTourServerMsg(JSON.stringify({ ...room, open: false, later: 1 }))).toEqual(room);
  });
  it('leaves out a room of the list this build cannot read', () => {
    const row = { room: 'r'.repeat(22), look: look('Ann'), friend: false, open: true, places: 4, taken: 1, rules: RULES };
    expect(readTourRooms({ rooms: [row, { ...row, places: 32 }, { ...row, taken: 5 }, { ...row, look: null }, null] })).toEqual([row]);
    expect(readTourRooms({ error: 'not-found' })).toBeNull();
  });
});
