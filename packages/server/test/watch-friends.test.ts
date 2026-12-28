import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROUTES, routePath, type Spectators, type WatchAsk, type WatchList } from '@wobble/shared';
import { encodeInputBody } from '@wobble/shared/match';
import type { AppDeps } from '../src/app';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { initializeDeletionJournal } from '../src/deletion-journal';
import { memoryWorld } from '../src/memory-world';
import { authDeps, login, type Account } from './match-http';
import { testApp } from './test-app';
import { digest, frames, head, table, viewer } from './watch-table';

// Friends watch a private match (#2895), over the real routes: who a spectator is comes from the signed-in presence socket alone.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const pause = (ms = 60) => new Promise(r => setTimeout(r, ms));
async function until(check: () => boolean | Promise<boolean>, why = ''): Promise<void> {
  for (let i = 0; i < 400 && !(await check()); i++) await pause(5);
  expect(await check(), why).toBe(true);
}
type Msg = Record<string, unknown> & { t: string };
type Name = 'host' | 'guest' | 'ann' | 'eve' | 'cid';

/** `host` plays `guest` in a room with a code. `ann` is a friend of the host, `eve` one of the guest, `cid` of nobody. */
async function world({ spectators = 'friends', watch, playtest }: { spectators?: Spectators | null; watch?: AppDeps['watch']; playtest?: 'quick' | 'code' } = {}) {
  let now = 1_000_000;
  const { store, auth: authStore } = memoryWorld(() => now), auth = authDeps(authStore, () => now);
  const dir = await mkdtemp(join(tmpdir(), 'wobble-watch-')), journalPath = join(dir, 'journal');
  await initializeDeletionJournal(journalPath);
  const app = await testApp({ store, ...auth.deps, now: () => now, deletion: { journalPath }, watch } as AppDeps);
  await app.ready();
  closers.push(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const who = {} as Record<Name, Account>, ids = {} as Record<Name, string>, accounts = {} as Record<Name, string>;
  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, as: Name, payload?: object) => app.inject({ method, url, headers: who[as].headers, ...(payload ? { payload } : {}) });
  for (const name of ['host', 'guest', 'ann', 'eve', 'cid'] as const) {
    who[name] = await login(app, store, auth.token, name);
    expect((await call('PUT', ROUTES.boardEntryWrite.path, name, { profileId: `prof-${name}`, name: `Board ${name}`, country: 'DE', chosen: false })).statusCode).toBe(200);
    accounts[name] = (await call('GET', ROUTES.accountSession.path, name)).json<{ accountId: string }>().accountId;
    ids[name] = (store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accounts[name])!;
  }
  const befriend = async (a: Name, b: Name) => {
    expect((await call('POST', ROUTES.friendRequestSend.path, a, { publicId: ids[b] })).statusCode).toBe(200);
    expect((await call('POST', routePath(ROUTES.friendRequestAccept.path, { publicId: ids[a] }), b)).statusCode).toBe(204);
  };
  const unfriend = async (a: Name, b: Name) => { expect((await call('DELETE', routePath(ROUTES.friendRemove.path, { publicId: ids[b] }), a)).statusCode).toBe(204); };
  await befriend('host', 'ann'); await befriend('guest', 'eve');
  const socket = async (path: string) => {
    const ws = await app.injectWS(path), inbox: Msg[] = [];
    let closed = false;
    ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as Msg); });
    ws.on('close', () => { closed = true; });
    return { ws, inbox, closed: () => closed, send: (m: unknown) => ws.send(JSON.stringify(m)), last: (t: string) => inbox.filter(m => m.t === t).at(-1) };
  };
  /** The presence socket of a signed-in player, once the server has answered it. */
  const presence = async (as: Name) => {
    const s = await socket('/presence');
    s.send({ t: 'hello', pass: (await call('POST', ROUTES.presencePass.path, as)).json<{ pass: string }>().pass });
    await until(() => s.inbox.length > 0);
    await pause(20);
    return { ...s, pass: () => s.last('watch-pass')?.pass as string | undefined, sees: (name: Name) => (s.inbox.filter(m => m.t === 'friend-match' && m.publicId === ids[name]).at(-1)?.match ?? null) as { id: string; sim: number } | null };
  };
  const host = await socket('/signal'), guest = await socket('/signal');
  const search = { t: 'quick', build: 'aaaaaaaaaaaa', playtest: true };
  host.send(playtest === 'quick' ? search : { t: 'create', ...(playtest ? { playtest: true } : {}) }); await until(() => !!host.last('room'));
  if (spectators) host.send({ t: 'spectators', who: spectators });
  guest.send(playtest === 'quick' ? search : { t: 'join', code: host.last('room')!.code }); await until(() => !!guest.last('joined'));
  const seats = { host: await presence('host'), guest: await presence('guest') };
  const play = async (seed = 7) => {
    host.send({ t: 'match', running: true }); await pause();
    for (const [s, name] of [[host, 'host'], [guest, 'guest']] as const) {
      const ask = s.last('watch') as WatchAsk | undefined;
      if (ask) seats[name].send({ t: 'watch-seat', key: ask.key });
      s.send({ t: 'watch-head', signedIn: true, head: { ...head, seed } });
    }
    await pause();
  };
  const list = async (pass?: string) => (await app.inject({ method: 'GET', url: `${ROUTES.watchMatches.path}?sim=7`, headers: pass ? { authorization: `Watch ${pass}` } : {} })).json<WatchList>();
  const open = async (id: string, pass?: string) => { const s = await socket('/watch'); s.send({ t: 'open', id, ...(pass ? { pass } : {}) }); await pause(30); return s; };
  return { app, store, call, who, ids, accounts, auth, befriend, unfriend, socket, presence, host, guest, seats, play, list, open, code: host.last('room')!.code as string, advance: (ms: number) => { now += ms; } };
}
type World = Awaited<ReturnType<typeof world>>;
const NOT_FOUND = [{ t: 'error', code: 'not-found' }];
/** `ann` watches the running match. */
async function watching(w: World) {
  const ann = await w.presence('ann');
  await w.play();
  await until(() => ann.sees('host') !== null, 'the friend hears of the match');
  return { ann, id: ann.sees('host')!.id, s: await w.open(ann.sees('host')!.id, ann.pass()) };
}

describe('friends watch a private match (#2895)', () => {
  it('tells the friends of both players, and nobody else, which match they can watch', async () => {
    const w = await world(), ann = await w.presence('ann'), eve = await w.presence('eve'), cid = await w.presence('cid');
    await w.play();
    await until(() => ann.sees('host') !== null && eve.sees('guest') !== null);
    expect(ann.sees('host')).toEqual({ id: eve.sees('guest')!.id, sim: 7 });
    expect(cid.last('friend-match')).toBeUndefined();
    w.host.send({ t: 'match', running: false });
    await until(() => ann.sees('host') === null && eve.sees('guest') === null, 'and that it is over');
  });

  it('is in the list of a friend only, before the public ones, and counts only there', async () => {
    const w = await world(), ann = await w.presence('ann'), eve = await w.presence('eve'), cid = await w.presence('cid');
    await w.play();
    const a = await w.socket('/signal'), b = await w.socket('/signal');
    for (const s of [a, b]) { s.send({ t: 'quick', build: 'abcdef012345' }); await pause(); }
    a.send({ t: 'match', running: true }); await pause();
    for (const s of [a, b]) s.send({ t: 'watch-head', signedIn: false, head });
    await until(async () => (await w.list(ann.pass())).running === 2);
    for (const friend of [ann, eve]) expect((await w.list(friend.pass())).matches.map(m => m.kind)).toEqual(['private', 'quick']);
    for (const pass of [cid.pass(), undefined, 'made-up']) expect(await w.list(pass)).toMatchObject({ running: 1, matches: [{ kind: 'quick' }] });
  });

  it('opens for a friend and for nobody who only knows its id', async () => {
    const w = await world(), { id, s } = await watching(w), cid = await w.presence('cid');
    w.host.send({ t: 'watch-inputs', from: 0, n: 60, body: encodeInputBody(frames(60)) }); w.guest.send({ t: 'watch-check', from: 0, n: 60, digest: digest(60) });
    await pause(); w.advance(5_000);
    w.host.send({ t: 'watch-inputs', from: 60, n: 60, body: encodeInputBody(frames(60)) }); w.guest.send({ t: 'watch-check', from: 60, n: 60, digest: digest(60) });
    await pause(); w.advance(5_000);
    await until(() => !!s.last('match'));
    expect(s.last('match')).toMatchObject({ id, kind: 'private' });
    for (const pass of [cid.pass(), undefined, 'made-up']) expect((await w.open(id, pass)).inbox).toEqual(NOT_FOUND);
  });

  it.each([['none'], [null]] as const)('stays closed for friends when the host said %s, and no player is asked for anything', async spectators => {
    const w = await world({ spectators }), ann = await w.presence('ann');
    await w.play(); await pause(1_200);
    expect([ann.sees('host'), await w.list(ann.pass())]).toEqual([null, { running: 0, matches: [] }]);
    expect([w.host.last('watch'), w.guest.last('watch')]).toEqual([undefined, undefined]);
  });

  it.each(['quick', 'code'] as const)('a playtest of a friend (%s) never has "Watch" in the friends list, whatever the host says (#2982)', async playtest => {
    const w = await world({ playtest }), ann = await w.presence('ann');
    await w.play(); await pause(1_200);
    expect([ann.sees('host'), await w.list(ann.pass())]).toEqual([null, { running: 0, matches: [] }]);
  });

  it.each<[string, (w: World) => Promise<void>]>([
    ['the friendship ends', w => w.unfriend('ann', 'host')],
    ['the player ends the friendship', w => w.unfriend('host', 'ann')],
    ['a player hides the online status', async w => { await w.call('PUT', ROUTES.presenceSettings.path, 'guest', { showStatus: false }); }],
    ['the spectator signs out', async w => { expect((await w.call('POST', ROUTES.accountLogout.path, 'ann')).statusCode).toBe(204); }],
    ['the account of the spectator is deleted', async w => {
      expect((await w.call('POST', ROUTES.accountDeleteLink.path, 'ann', {})).statusCode).toBe(202);
      expect((await w.call('POST', ROUTES.accountDelete.path, 'ann', { token: w.auth.token(), confirm: true })).statusCode).toBe(204);
    }],
    // The seats keep who plays: a player who is signed out is no longer the friend that people watch.
    ['the player signs out', async w => { expect((await w.call('POST', ROUTES.accountLogout.path, 'host')).statusCode).toBe(204); }],
    ['the other player signs out', async w => { expect((await w.call('POST', ROUTES.accountLogout.path, 'guest')).statusCode).toBe(204); }],
    ['the host changes the choice', async w => { w.host.send({ t: 'spectators', who: 'none' }); }],
    ['another person gets the host seat', async w => {
      w.host.send({ t: 'leave' }); w.host.ws.close(); await until(() => !!w.guest.last('peer-left'));
      const other = await w.socket('/signal'); other.send({ t: 'join', code: w.code });
    }],
  ])('ends watching when %s, and the pass opens nothing any more', async (_, happens) => {
    const w = await world(), { ann, id, s } = await watching(w), pass = ann.pass();
    expect(s.inbox).toEqual([]);
    await happens(w);
    await until(() => s.closed(), 'the socket ends');
    expect(s.inbox.at(-1)).toMatchObject({ t: 'end' });
    expect((await w.open(id, pass)).inbox).toEqual(NOT_FOUND);
    expect((await w.list(pass)).running).toBe(0);
  });

  it('gives the seat back to nobody who signed out, and says nothing to friends any more', async () => {
    const w = await world(), { ann, id } = await watching(w);
    await w.call('POST', ROUTES.accountLogout.path, 'host');
    w.seats.host.send({ t: 'watch-seat', key: (w.host.last('watch') as WatchAsk).key });
    await until(() => ann.sees('host') === null); await pause(300);
    expect((await w.open(id, ann.pass())).inbox).toEqual(NOT_FOUND);
  });

  it.each([['a friend', 'ann'], ['a player', 'host']] as const)('ends for the other devices that %s signs out, and only there', async (_, who) => {
    const w = await world(), { id, s } = await watching(w), old = w.who[who];
    // A second device of the same account signs the first one out.
    w.who[who] = await login(w.app, w.store, w.auth.token, who);
    const here = await w.presence(who), eve = await w.presence('eve'), theirs = await w.open(id, eve.pass());
    const kept = who === 'ann' ? await w.open(id, here.pass()) : null;
    expect((await w.call('POST', ROUTES.accountLogoutOthersCode.path, who, {})).statusCode).toBe(202);
    expect(s.closed()).toBe(false);
    expect((await w.call('POST', ROUTES.accountLogoutOthers.path, who, { code: w.auth.signOutCode(), confirm: true })).statusCode).toBe(204);
    await until(() => s.closed(), 'the socket ends'); await pause(300);
    expect(s.inbox.at(-1)).toMatchObject({ t: 'end' });
    // Who plays on a device that was signed out closes the match for everybody; a friend only for that device.
    expect([kept?.closed(), theirs.closed()]).toEqual(who === 'ann' ? [false, false] : [undefined, true]);
    expect(old.cookie).not.toBe(w.who[who].cookie);
  });

  it('goes on for a friend of the other player when one friendship ends', async () => {
    const w = await world(), { id, s } = await watching(w), eve = await w.presence('eve'), theirs = await w.open(id, eve.pass());
    await w.unfriend('ann', 'host');
    await until(() => s.closed()); await pause(300);
    expect([theirs.closed(), theirs.inbox]).toEqual([false, []]);
  });

  it('keeps a spectator whose page is hidden: only the presence socket closes, and its pass is worth nothing', async () => {
    const w = await world(), { ann, id, s } = await watching(w), pass = ann.pass();
    ann.ws.terminate(); await pause(600);
    expect(s.closed()).toBe(false);
    expect((await w.open(id, pass)).inbox).toEqual(NOT_FOUND);
  });

  it('tells a new friend at once, and an account that connects during the match', async () => {
    const w = await world(), cid = await w.presence('cid');
    await w.play();
    const late = await w.presence('ann');
    await until(() => late.sees('host') !== null);
    await w.befriend('host', 'cid');
    await until(() => cid.sees('host') !== null);
    expect((await w.open(cid.sees('host')!.id, cid.pass())).inbox).toEqual([]);
  });

  it('gives no account id, room code or seat to a friend', async () => {
    const w = await world(), { ann, s } = await watching(w), said = JSON.stringify([ann.inbox, s.inbox, await w.list(ann.pass())]);
    for (const secret of [w.accounts.host, w.accounts.guest, w.accounts.ann, w.code, w.host.last('room')!.seat as string, w.guest.last('joined')!.seat as string, (w.host.last('watch') as WatchAsk).key]) expect(said).not.toContain(secret);
  });

  it('says nothing about watching when the server has it switched off', async () => {
    const w = await world({ watch: { enabled: false } }), ann = await w.presence('ann');
    await w.play(); await pause(1_200);
    expect([ann.pass(), ann.last('friend-match')]).toEqual([undefined, undefined]);
  });
});

/** A private match on the hub alone: `h` hosts and is a friend of `ann` and `eve`, the guest has no account. */
async function privateTable(friends: Record<string, string[]> = { h: ['ann', 'eve'] }) {
  const t = table({ kind: null, friends }), claim = async () => { t.hub.claim(t.asked.host.at(-1)!.key, 'h', 'session-h'); await pause(5); };
  t.room({ spectators: 'friends' }); t.heads({}, true); await claim();
  const passOf = (who: string) => t.hub.pass(who, `session-${who}`), id = () => t.hub.matches().get('h')?.id;
  /** The match is over, and what is left of it has been seen. */
  const over = () => { for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 120 }); t.pass(6_000); };
  const again = async (seed = 8) => { t.room({ running: false, spectators: 'friends' }); t.room({ spectators: 'friends' }); await claim(); t.heads({ seed }, true); t.pass(500); };
  return { ...t, passOf, id, over, again };
}

describe('a rematch and changes of friends (#2895)', () => {
  it('shows the rematch to those who are still friends, one by one', async () => {
    const friends = { h: ['ann', 'eve'] }, t = await privateTable(friends), ann = viewer(), eve = viewer();
    expect([t.hub.open(t.id()!, ann.v, t.passOf('ann')), t.hub.open(t.id()!, eve.v, t.passOf('eve'))]).toEqual(['ok', 'ok']);
    t.both(0, 120); t.skip(5_000); t.over();
    for (const s of [ann, eve]) expect(s.got.at(-1)).toMatchObject({ t: 'end', rematch: true });
    friends.h = ['eve']; t.hub.setFriends('h', friends.h);
    await t.again(); t.both(0, 120); t.skip(5_000);
    expect([ann.kinds().filter(k => k === 'match'), eve.kinds().filter(k => k === 'match')]).toEqual([['match'], ['match', 'match']]);
    t.pass(180_000);
    expect(ann.got.at(-1)).toEqual({ t: 'end', reason: 'over' });
  });

  it('does not show the rematch to somebody who signed out while waiting for it', async () => {
    const t = await privateTable(), ann = viewer();
    t.hub.open(t.id()!, ann.v, t.passOf('ann')); t.both(0, 120); t.skip(5_000); t.over();
    t.hub.signOut(who => who.session === 'session-ann');
    await t.again(); t.both(0, 120); t.skip(5_000);
    expect(ann.kinds().filter(k => k === 'match')).toEqual(['match']);
  });

  it('stays closed for the rematch of a player who signed out, until they sign in again', async () => {
    const t = await privateTable(), ann = viewer();
    t.hub.signOut(who => who.session === 'session-h');
    expect([t.id(), t.hub.open([...t.hub.list(7, t.passOf('ann')).matches][0]?.id ?? '', ann.v, t.passOf('ann'))]).toEqual([undefined, 'not-found']);
    t.room({ running: false, spectators: 'friends' }); t.room({ spectators: 'friends' }); t.heads({ seed: 8 }, true); await pause(5);
    expect(t.id()).toBeUndefined();
    await t.again(9);
    expect(t.id()).toBeDefined();
  });

  it('leaves a public match open when a player signs out', async () => {
    const t = table({ friends: { h: ['ann'] } });
    t.room(); t.heads({}, true); t.hub.claim(t.asked.host.at(-1)!.key, 'h', 'session-h'); await pause(5);
    expect(t.hub.list(7).running).toBe(1);
    t.hub.signOut(who => who.session === 'session-h');
    expect(t.hub.list(7).running).toBe(1);
  });

  it('does not take friends from a read that began before the friendship ended', async () => {
    const friends = { h: ['ann'], ann: ['h'] }, t = table({ kind: null, friends });
    t.room({ spectators: 'friends' }); t.heads({}, true);
    t.hub.claim(t.asked.host.at(-1)!.key, 'h', 'session-h');
    friends.h = []; t.hub.setFriends('ann', []);
    await pause(5);
    expect(t.hub.matches().size).toBe(0);
  });
});
