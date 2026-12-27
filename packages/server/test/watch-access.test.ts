import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CUSTOM_DEFAULT, ROUTES, parseWatchList, type RankedMode, type WatchAsk, type WatchHead, type WatchList, type WatchServerMsg } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { initializeDeletionJournal } from '../src/deletion-journal';
import { memoryWorld } from '../src/memory-world';
import type { Member, RoomView } from '../src/rooms';
import { createWatchHub } from '../src/watch';
import { authDeps, login, type Account } from './match-http';
import { testApp } from './test-app';

// Who may be watched (#2895): the server decides it for the list, for opening a match and while somebody watches.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
const head: WatchHead = { seed: 7, sim: 7, rules: { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ballR: 22, maxTouches: 3 }, daytime: 'noon', seasons: [], looks: [look('Anna'), look('Ben')] };

async function until(check: () => boolean | Promise<boolean>, why = ''): Promise<void> {
  for (let i = 0; i < 300 && !(await check()); i++) await new Promise(r => setTimeout(r, 5));
  expect(await check(), why).toBe(true);
}
async function socket(app: FastifyInstance, path: string) {
  const ws = await app.injectWS(path), inbox: { t: string }[] = [];
  ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as { t: string }); });
  return { ws, inbox, send: (m: unknown) => ws.send(JSON.stringify(m)), of: <T extends { t: string }>(t: T['t']) => inbox.filter((m): m is T => m.t === t) };
}

/** A quick match of the account `ann` against somebody without an account. */
async function world() {
  const now = () => 1_000_000, { store, auth: authStore } = memoryWorld(now), auth = authDeps(authStore, now);
  const dir = await mkdtemp(join(tmpdir(), 'wobble-watch-')), journalPath = join(dir, 'journal');
  await initializeDeletionJournal(journalPath);
  const app = await testApp({ store, ...auth.deps, now, deletion: { journalPath } } as AppDeps);
  await app.ready();
  closers.push(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const ann: Account = await login(app, store, auth.token, 'ann');
  const call = (method: 'POST' | 'PUT', url: string, payload: object = {}) => app.inject({ method, url, headers: ann.headers, payload });
  expect((await call('PUT', ROUTES.boardEntryWrite.path, { profileId: 'prof-ann', name: 'Board ann', country: 'DE', chosen: false })).statusCode).toBe(200);
  const show = async (showStatus: boolean) => { expect((await call('PUT', ROUTES.presenceSettings.path, { showStatus })).statusCode).toBe(204); };
  const presence = async () => {
    const s = await socket(app, '/presence');
    s.send({ t: 'hello', pass: (await call('POST', ROUTES.presencePass.path)).json<{ pass: string }>().pass });
    await until(() => s.inbox.length > 0);
    return s;
  };
  const host = await socket(app, '/signal'), guest = await socket(app, '/signal');
  host.send({ t: 'quick', build: 'abcdef012345' }); await until(() => host.inbox.length > 0);
  guest.send({ t: 'quick', build: 'abcdef012345' }); await until(() => guest.inbox.length > 0);
  host.send({ t: 'match', running: true });
  await until(() => host.of('watch').length > 0 && guest.of('watch').length > 0);
  const key = host.of<WatchAsk>('watch')[0]!.key;
  const heads = (signedIn = true) => { host.send({ t: 'watch-head', signedIn, head }); guest.send({ t: 'watch-head', signedIn: false, head }); };
  const listed = async () => (await app.inject({ method: 'GET', url: '/watch/matches?sim=7' })).json<WatchList>().matches;
  const remove = async () => {
    expect((await call('POST', ROUTES.accountDeleteLink.path)).statusCode).toBe(202);
    expect((await call('POST', ROUTES.accountDelete.path, { token: auth.token(), confirm: true })).statusCode).toBe(204);
  };
  return { app, show, presence, key, heads, listed, remove };
}
const pause = () => new Promise(r => setTimeout(r, 60));

describe('who may be watched (#2895)', () => {
  it('lists a match of a signed-in player only after the account itself took the seat', async () => {
    const w = await world();
    w.heads(); await pause();
    expect(await w.listed(), 'signed in, but nobody knows which account').toEqual([]);
    (await w.presence()).send({ t: 'watch-seat', key: w.key });
    await until(async () => (await w.listed()).length === 1);
  });

  it('lists a match between two players without an account', async () => {
    const w = await world();
    w.heads(false);
    await until(async () => (await w.listed()).length === 1);
  });

  it('keeps a player who hides the online status out of the list, and a known id does not open the match', async () => {
    const w = await world();
    w.heads(); (await w.presence()).send({ t: 'watch-seat', key: w.key });
    await until(async () => (await w.listed()).length === 1);
    const { id } = (await w.listed())[0]!;
    await w.show(false);
    expect(await w.listed()).toEqual([]);
    const viewer = await socket(w.app, '/watch');
    viewer.send({ t: 'open', id });
    await until(() => viewer.inbox.length > 0);
    expect(viewer.inbox).toEqual([{ t: 'error', code: 'not-found' }]);
  });

  it('reads the switch as it was set before the match', async () => {
    const w = await world();
    await w.show(false);
    w.heads(); (await w.presence()).send({ t: 'watch-seat', key: w.key }); await pause();
    expect(await w.listed()).toEqual([]);
  });

  it('ends watching at once when the player hides the status during the match, and lists it again after', async () => {
    const w = await world();
    w.heads(); (await w.presence()).send({ t: 'watch-seat', key: w.key });
    await until(async () => (await w.listed()).length === 1);
    const viewer = await socket(w.app, '/watch');
    viewer.send({ t: 'open', id: (await w.listed())[0]!.id }); await pause();
    await w.show(false);
    await until(() => viewer.inbox.length > 0);
    expect(viewer.inbox).toEqual([{ t: 'end', reason: 'unavailable' }]);
    await w.show(true);
    expect(await w.listed()).toHaveLength(1);
  });

  it('does not show a deleted account', async () => {
    const w = await world();
    w.heads(); (await w.presence()).send({ t: 'watch-seat', key: w.key });
    await until(async () => (await w.listed()).length === 1);
    await w.remove();
    expect(await w.listed()).toEqual([]);
  });

  it('knows the accounts of a ranked match without their word, whatever a client says', async () => {
    const shown = new Map([['a', true], ['b', false]]);
    const hub = createWatchHub({ now: () => 0, perMatch: 9, total: 9, player: async id => ({ showStatus: shown.get(id) ?? false, friends: [] }) });
    const member = (): Member => ({ send: () => {} }), host = member(), guest = member();
    const room: RoomView = { host, guest, running: true, kind: 'ranked', seats: { host: 's1', guest: 's2' }, accounts: { host: 'a', guest: 'b' } };
    hub.room('CODE', room);
    for (const m of [host, guest]) hub.receive('CODE', m, { t: 'watch-head', signedIn: false, head });
    await pause();
    expect(hub.list(7).running).toBe(0);
    hub.showStatus('b', true);
    expect(hub.list(7).matches[0]).toMatchObject({ kind: 'ranked' });
    const heard: WatchServerMsg[] = [];
    expect(hub.open(hub.list(7).matches[0]!.id, { send: raw => { heard.push(JSON.parse(raw) as WatchServerMsg); }, buffered: 0, close: () => {} })).toBe('ok');
    hub.showStatus('a', false); hub.pump();
    expect(heard).toEqual([{ t: 'end', reason: 'unavailable' }]);
  });

  it('2926 marks a ranked Turbo match in the list; the mode is the queue\'s, whatever the games say', async () => {
    const hub = createWatchHub({ now: () => 0, perMatch: 9, total: 9, player: async () => ({ showStatus: true, friends: [] }) });
    /** `queue`: the mode the server paired the room for; `said`: what the games say about their rules. */
    const start = (code: string, kind: 'ranked' | 'quick', queue: RankedMode | undefined, said: boolean) => {
      const member = (): Member => ({ send: () => {} }), host = member(), guest = member();
      hub.room(code, { host, guest, running: true, kind, seats: { host: `${code}1`, guest: `${code}2` }, accounts: { host: `${code}a`, guest: `${code}b` }, mode: queue });
      for (const m of [host, guest]) hub.receive(code, m, { t: 'watch-head', signedIn: false, head: { ...head, looks: [look(code), look('Ben')], rules: { ...head.rules, turbo: said } } });
    };
    start('T', 'ranked', 'turbo', false); start('C', 'ranked', 'classic', true); start('Q', 'quick', undefined, true);
    await pause();
    const sent = JSON.parse(JSON.stringify(hub.list(7))) as unknown;
    for (const got of [sent, parseWatchList(sent)]) expect((got as WatchList).matches.map(m => [m.looks[0].name, 'turbo' in m ? m.turbo : null]).sort()).toEqual([['C', null], ['Q', null], ['T', true]]);
  });

  it('2926 keeps the mark of the queue for a rematch that is watched, whatever its games say', async () => {
    const hub = createWatchHub({ now: () => 0, perMatch: 9, total: 9, player: async () => ({ showStatus: true, friends: [] }) });
    const member = (): Member => ({ send: () => {} }), host = member(), guest = member();
    const play = async (seed: number) => { for (const m of [host, guest]) hub.receive('R', m, { t: 'watch-head', signedIn: false, head: { ...head, seed } }); await pause(); return hub.list(7).matches; };
    hub.room('R', { host, guest, running: true, kind: 'ranked', seats: { host: 's1', guest: 's2' }, accounts: { host: 'a', guest: 'b' }, mode: 'turbo' });
    const first = (await play(7))[0]!;
    expect(hub.open(first.id, { send: () => {}, buffered: 0, close: () => {} })).toBe('ok');
    const again = await play(8);
    expect(again).toMatchObject([{ kind: 'ranked', turbo: true }]);
    expect(again[0]!.id).not.toBe(first.id);
  });

  it('forgets the account of a seat when another person takes it, not when the same one comes back', async () => {
    const hub = createWatchHub({ now: () => 0, perMatch: 9, total: 9, player: async () => ({ showStatus: true, friends: [] }) });
    const keys: string[] = [], member = (): Member => ({ send: m => { if (m.t === 'watch') keys.push(m.key); } });
    const host = member(), first = member(), back = member(), other = member();
    const room = (guest: Member | null, seat: string): RoomView => ({ host, guest, running: true, kind: 'quick', seats: { host: 's1', guest: seat } });
    hub.room('CODE', room(first, 's2'));
    const key = keys.at(-1)!;
    hub.receive('CODE', host, { t: 'watch-head', signedIn: false, head }); hub.receive('CODE', first, { t: 'watch-head', signedIn: true, head });
    hub.claim(key, 'a', 'session-a'); await pause();
    expect(hub.list(7).running).toBe(1);
    hub.room('CODE', room(null, 's2')); hub.room('CODE', room(back, 's2'));
    expect([keys.at(-1), hub.list(7).running]).toEqual([key, 1]);
    hub.room('CODE', room(null, 's2')); hub.room('CODE', room(other, 's3'));
    expect(keys.at(-1)).not.toBe(key);
    expect(hub.list(7).running).toBe(0);
  });
});
