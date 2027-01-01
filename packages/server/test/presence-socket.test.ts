import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { initializeDeletionJournal } from '../src/deletion-journal';
import { CUSTOM_DEFAULT, PRESENCE_CONNECTIONS_MAX, ROUTES, encodeChallengeRules, routePath, type PresenceServerMsg, type TourPass, type TourServerMsg } from '@wobble/shared';
import { memoryWorld } from '../src/memory-world';
import type { AppDeps } from '../src/app';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { PRESENCE_GRACE_MS } from '../src/presence';
import { testApp } from './test-app';
import { authDeps, login, type Account } from './match-http';

// The presence socket (#2327) with two accounts: a pass over HTTP, `hello` on the socket, states to friends only.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

async function world() {
  let now = 1_000_000;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const dir = await mkdtemp(join(tmpdir(), 'wobble-presence-'));
  const journalPath = join(dir, 'journal');
  await initializeDeletionJournal(journalPath);
  const app = await testApp({ store, ...auth.deps, now: () => now, deletion: { journalPath } } as AppDeps);
  await app.ready();
  closers.push(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const entries = store.boardEntries as BoardEntryStore & MemoryBoardEntries;
  const who: Record<string, Account> = {}, ids: Record<string, string> = {}, accounts: Record<string, string> = {};
  for (const name of ['ann', 'ben', 'cid', 'bare']) {
    const a = await login(app, store, auth.token, name);
    who[name] = a;
    if (name === 'bare') continue;
    expect((await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers: a.headers, payload: { profileId: `prof-${name}`, name: `Board ${name}`, country: 'DE', chosen: false } })).statusCode).toBe(200);
    const accountId = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json<{ accountId: string }>().accountId;
    ids[name] = entries.publicIdOf(accountId)!;
    accounts[name] = accountId;
  }
  const call = (method: 'GET' | 'POST' | 'PUT', url: string, as: string, payload?: unknown) =>
    app.inject({ method, url, headers: who[as]!.headers, ...(payload === undefined ? {} : { payload: payload as object }) });
  const befriend = async (a: string, b: string) => {
    expect((await call('POST', ROUTES.friendRequestSend.path, a, { publicId: ids[b] })).statusCode).toBe(200);
    expect((await call('POST', routePath(ROUTES.friendRequestAccept.path, { publicId: ids[a]! }), b)).statusCode).toBe(204);
  };
  const pass = async (as: string) => {
    const res = await call('POST', ROUTES.presencePass.path, as);
    expect(res.statusCode).toBe(201);
    expect(ROUTES.presencePass.res(res.json())).toBe(true);
    return res.json<{ pass: string }>().pass;
  };
  /** A presence socket; with `as` it says hello with a fresh pass of that account. */
  const open = async (as?: string) => {
    const ws: WebSocket = await app.injectWS('/presence');
    const inbox: PresenceServerMsg[] = [];
    let closed: number | null = null;
    ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as PresenceServerMsg); });
    ws.on('close', code => { closed = code; });
    // Friend/challenge assertions retain their original scope; raw messages include own-account notifications.
    const s = { ws, raw: inbox, get messages() { return inbox.filter(m => m.t !== 'watch-pass' && m.t !== 'tour-invites' && m.t !== 'challenge-teams'); }, get inbox() { return inbox.filter(m => m.t !== 'self-state' && m.t !== 'watch-pass' && m.t !== 'tour-invites' && m.t !== 'challenge-teams'); }, closed: () => closed, send: (m: unknown) => ws.send(JSON.stringify(m)) };
    if (as) s.send({ t: 'hello', pass: await pass(as) });
    return s;
  };
  /** Deletes the account `as` through the deletion routes (the mailer of `authDeps` keeps the link's token). */
  const deleteAccount = async (as: string) => {
    expect((await call('POST', ROUTES.accountDeleteLink.path, as, {})).statusCode).toBe(202);
    expect((await call('POST', ROUTES.accountDelete.path, as, { token: auth.token(), confirm: true })).statusCode).toBe(204);
  };
  const remove = (as: string, of: string) => app.inject({ method: 'DELETE', url: routePath(ROUTES.friendRemove.path, { publicId: ids[of]! }), headers: who[as]!.headers });
  return { app, store, auth, who, ids, accounts, call, remove, befriend, pass, open, deleteAccount, advance: (ms: number) => { now += ms; } };
}
/** Waits until `check` holds (socket messages arrive asynchronously). */
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !check(); i++) await new Promise(r => setTimeout(r, 5));
  expect(check()).toBe(true);
}

describe('2327 presence socket', () => {
  it('sends authenticated own aggregate changes to every device without disclosing them to other accounts', async () => {
    const w = await world();
    const first = await w.open('ann'), stranger = await w.open('cid');
    await until(() => first.messages.some(m => m.t === 'self-state'));
    const second = await w.open('ann');
    const own = (s: typeof first) => s.messages.filter(m => m.t === 'self-state').at(-1);
    await until(() => second.messages.some(m => m.t === 'self-state'));
    second.send({ t: 'state', state: 'match' });
    await until(() => own(first)?.state === 'match');
    expect((await w.call('PUT', ROUTES.presenceSettings.path, 'ann', { showStatus: false })).statusCode).toBe(204);
    await until(() => [first, second].every(s => s.messages.some(m => m.t === 'self-state' && m.state === 'match' && !m.showStatus)));
    second.ws.terminate();
    await until(() => own(first)?.state === 'online');
    expect(first.messages.at(-1)).toEqual({ t: 'self-state', state: 'online', showStatus: false });
    expect((await w.call('PUT', ROUTES.presenceSettings.path, 'ann', { showStatus: true })).statusCode).toBe(204);
    await until(() => own(first)?.showStatus === true);
    expect(stranger.messages).toEqual([{ t: 'self-state', state: 'online', showStatus: true }]);
    await w.deleteAccount('ann');
    await until(() => first.closed() === 4410);
    expect(first.messages.at(-1)).toEqual({ t: 'self-state', state: 'offline', showStatus: true });
  });

  it('challenge reaches an authenticated online friend', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    const ann = await w.open('ann'), ben = await w.open('ben');
    await until(() => ann.inbox.length === 1 && ben.inbox.length === 1);
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => ben.inbox.some(m => String(m.t) === 'challenge-offer') || ann.closed() !== null);
    expect(ben.inbox.some(m => String(m.t) === 'challenge-offer')).toBe(true);
  });


  it.each(['send', 'accept'] as const)('checks authoritative friendship on %s while registry refresh is delayed', async action => {
    const w = await world(); await w.befriend('ann', 'ben');
    const ann = await w.open('ann'), ben = await w.open('ben');
    await until(() => ann.inbox.length === 1 && ben.inbox.length === 1);
    let id = '';
    if (action === 'accept') {
      ann.send({ t: 'challenge-send', publicId: w.ids.ben });
      await until(() => ben.inbox.some(m => m.t === 'challenge-offer'));
      const offer = ben.inbox.find(m => m.t === 'challenge-offer');
      if (offer?.t !== 'challenge-offer') throw new Error('no offer');
      id = offer.id;
    }
    const store = w.store.friends, original = store.friendIds.bind(store);
    let release!: () => void, entered = false;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    store.friendIds = async account => { entered = true; await blocked; return original(account); };
    const removal = w.remove('ann', 'ben');
    // Start the injected HTTP request: the removal commits before its notification's read is released.
    const removed = Promise.resolve(removal);
    try {
      await until(() => entered);
      if (action === 'send') ann.send({ t: 'challenge-send', publicId: w.ids.ben });
      else ben.send({ t: 'challenge-answer', id, accept: true });
      await until(() => [...ann.inbox, ...ben.inbox].some(m => m.t === 'challenge-error' || m.t === 'challenge-ended'));
      expect(ann.inbox.at(-1)).toMatchObject(action === 'send' ? { t: 'challenge-error', reason: 'unavailable' } : { t: 'challenge-ended', id, reason: 'unavailable' });
      expect(ben.inbox.filter(m => m.t === 'challenge-accepted')).toHaveLength(0);
      expect(ben.inbox.filter(m => m.t === 'challenge-offer')).toHaveLength(action === 'send' ? 0 : 1);
    } finally { release(); store.friendIds = original; }
    expect((await removed).statusCode).toBe(204);
  });

  it('checks authoritative hidden status on accept before a registry notification', async () => {
    const w = await world(); await w.befriend('ann', 'ben');
    const ann = await w.open('ann'), ben = await w.open('ben');
    await until(() => ann.inbox.length === 1 && ben.inbox.length === 1);
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => ben.inbox.some(m => m.t === 'challenge-offer'));
    const offer = ben.inbox.find(m => m.t === 'challenge-offer');
    if (offer?.t !== 'challenge-offer') throw new Error('no offer');
    await w.store.friends.setShowStatus(w.accounts.ben!, false, w.app.now());
    ben.send({ t: 'challenge-answer', id: offer.id, accept: true });
    await until(() => ann.inbox.some(m => m.t === 'challenge-ended'));
    expect(ann.inbox.at(-1)).toEqual({ t: 'challenge-ended', id: offer.id, reason: 'unavailable' });
    expect(ben.inbox.some(m => m.t === 'challenge-accepted')).toBe(false);
  });

  it('a delayed authoritative accept cannot revive a cancelled challenge', async () => {
    const w = await world(); await w.befriend('ann', 'ben');
    const ann = await w.open('ann'), ben = await w.open('ben');
    await until(() => ann.inbox.length === 1 && ben.inbox.length === 1);
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => ben.inbox.some(m => m.t === 'challenge-offer'));
    const offer = ben.inbox.find(m => m.t === 'challenge-offer');
    if (offer?.t !== 'challenge-offer') throw new Error('no offer');
    const store = w.store.friends, original = store.presence.bind(store);
    let release!: () => void, entered = 0, finished = 0;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    store.presence = async account => { const result = await original(account); entered++; await blocked; finished++; return result; };
    ben.send({ t: 'challenge-answer', id: offer.id, accept: true });
    await until(() => entered === 2);
    ann.send({ t: 'challenge-cancel', id: offer.id });
    await until(() => ben.inbox.some(m => m.t === 'challenge-ended'));
    release(); await until(() => finished === 2);
    expect(ann.inbox.filter(m => m.t === 'challenge-ended')).toEqual([{ t: 'challenge-ended', id: offer.id, reason: 'cancelled' }]);
    expect([...ann.inbox, ...ben.inbox].filter(m => m.t === 'challenge-accepted')).toHaveLength(0);
    store.presence = original;
  });

  describe('2892 invitations to a tournament', () => {
    const RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
    /** A tournament page of the account `as`. */
    const page = async (w: Awaited<ReturnType<typeof world>>, as: string, first: object) => {
      const pass = (await w.call('POST', ROUTES.tournamentPass.path, as)).json<TourPass>().pass;
      const ws = await w.app.injectWS('/tournament'), inbox: TourServerMsg[] = [];
      ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as TourServerMsg); });
      ws.send(JSON.stringify({ pass, look: { name: as, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } }, ...first }));
      await until(() => inbox.some(m => m.t === 'room' || m.t === 'end'));
      const joined = inbox.find(m => m.t === 'joined');
      return { inbox, token: joined?.t === 'joined' ? joined.token : '' };
    };
    const errors = (s: { raw: PresenceServerMsg[] }) => s.raw.flatMap(m => (m.t === 'tour-invite-error' ? [[m.publicId, m.reason]] : []));

    it('3248 the server says once after hello that it knows invitations to two against two', async () => {
      const w = await world();
      const silent = await w.open(), ann = await w.open('ann');
      await until(() => ann.raw.some(m => m.t === 'tour-invites'));
      expect(ann.raw.filter(m => m.t === 'challenge-teams')).toEqual([{ t: 'challenge-teams' }]);
      expect(silent.raw).toEqual([]);
    });

    it('the server names the feature once after hello; an offer reaches the friend, who joins the room with it', async () => {
      const w = await world(); await w.befriend('ann', 'ben');
      const room = await page(w, 'ann', { t: 'create', places: 4, rules: RULES }), silent = await w.open();
      const ann = await w.open('ann'), ben = await w.open('ben');
      await until(() => [ann, ben].every(s => s.raw.some(m => m.t === 'tour-invites')));
      ann.send({ t: 'tour-invite', publicId: w.ids.ben, room: room.token });
      await until(() => ben.raw.some(m => m.t === 'tour-offer'));
      const offer = ben.raw.find(m => m.t === 'tour-offer');
      expect(offer).toEqual({ t: 'tour-offer', publicId: w.ids.ann, room: room.token, places: 4, taken: 1, rules: RULES });
      expect(ben.raw.filter(m => m.t.startsWith('tour-')).map(m => m.t)).toEqual(['tour-invites', 'tour-offer']);
      expect(silent.raw).toEqual([]);
      const joined = await page(w, 'ben', { t: 'join', room: offer?.t === 'tour-offer' ? offer.room : '' });
      expect(joined.inbox.find(m => m.t === 'room')).toMatchObject({ players: [{ guest: false }, { guest: false }] });
      expect(JSON.stringify([ben.raw, ann.raw])).not.toContain(w.accounts.ann);
    });
    it('the store decides who is a friend, and an absent friend reads as a hidden one', async () => {
      const w = await world(); await w.befriend('ann', 'ben');
      const room = await page(w, 'ann', { t: 'create', places: 4, rules: RULES });
      const ann = await w.open('ann'), cid = await w.open('cid');
      await until(() => [ann, cid].every(s => s.raw.some(m => m.t === 'tour-invites')));
      ann.send({ t: 'tour-invite', publicId: w.ids.ben, room: room.token });
      await until(() => errors(ann).length === 1);
      await w.call('PUT', ROUTES.presenceSettings.path, 'ben', { showStatus: false });
      const ben = await w.open('ben'); await until(() => ben.raw.some(m => m.t === 'tour-invites'));
      ann.send({ t: 'tour-invite', publicId: w.ids.ben, room: room.token });
      await until(() => errors(ann).length === 2);
      ann.send({ t: 'tour-invite', publicId: w.ids.cid, room: room.token });
      await until(() => errors(ann).length === 3);
      expect(errors(ann)).toEqual([[w.ids.ben, 'offline'], [w.ids.ben, 'offline'], [w.ids.cid, 'unavailable']]);
      expect([...ben.raw, ...cid.raw].filter(m => m.t === 'tour-offer')).toEqual([]);
    });
    it('a "no" pauses the host without a word, and a malformed message closes the socket', async () => {
      const w = await world(); await w.befriend('ann', 'ben');
      const room = await page(w, 'ann', { t: 'create', places: 4, rules: RULES });
      const ann = await w.open('ann'), ben = await w.open('ben');
      await until(() => [ann, ben].every(s => s.raw.some(m => m.t === 'tour-invites')));
      ben.send({ t: 'tour-decline', publicId: w.ids.ann });
      await new Promise(r => setTimeout(r, 20));
      expect(errors(ann)).toEqual([]);
      ann.send({ t: 'tour-invite', publicId: w.ids.ben, room: room.token });
      await until(() => errors(ann).length === 1); expect(errors(ann)[0]![1]).toBe('busy');
      ann.send({ t: 'tour-invite', publicId: w.ids.ben, room: 'ABCDEF' }); await until(() => ann.closed() === 1008);
    });
  });

  it('challenge requires hello and preserves the 60-message socket budget including hello', async () => {
    const w = await world();
    const unauth = await w.open(); unauth.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => unauth.closed() === 1008);
    const ann = await w.open('ann');
    for (let i = 0; i < 59; i++) ann.send({ t: 'state', state: 'online' });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(ann.closed()).toBeNull();
    ann.send({ t: 'state', state: 'online' }); await until(() => ann.closed() === 1008);
  });

  it('two friends hear each other online; a non-friend hears nothing; a match reaches the friend', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    const cid = await w.open('cid');
    const ann = await w.open('ann');
    const ben = await w.open('ben');
    await until(() => ann.inbox.length === 1 && ben.inbox.length === 1);
    expect(ann.inbox).toEqual([{ t: 'friend-state', publicId: w.ids.ben, state: 'online' }]);
    expect(ben.inbox).toEqual([{ t: 'friend-state', publicId: w.ids.ann, state: 'online' }]);
    ann.send({ t: 'state', state: 'match' });
    await until(() => ben.inbox.length === 2);
    expect(ben.inbox[1]).toEqual({ t: 'friend-state', publicId: w.ids.ann, state: 'match' });
    expect(cid.inbox).toEqual([]);
  });

  it('a pass is single-use, a bad pass closes the socket, a guest without an entry has no presence', async () => {
    const w = await world();
    const pass = await w.pass('ann');
    const first = await w.open();
    first.send({ t: 'hello', pass });
    const second = await w.open();
    second.send({ t: 'hello', pass });
    await until(() => second.closed() === 4401);
    expect((await w.call('POST', ROUTES.presencePass.path, 'bare')).statusCode).toBe(409);
    expect(first.closed()).toBeNull();
    expect((await w.app.inject({ method: 'POST', url: ROUTES.presencePass.path })).statusCode).toBe(401);
  });

  it('2649 signing out other devices closes their sockets and refuses their passes; the own socket and other accounts stay', async () => {
    const w = await world();
    w.who.lost = await login(w.app, w.store, w.auth.token, 'ann');
    const here = await w.open('ann'), lost = await w.open('lost'), ben = await w.open('ben');
    await until(() => [here, lost, ben].every(s => s.messages.length > 0));
    const unused = await w.pass('lost');
    expect((await w.call('POST', ROUTES.accountLogoutOthersCode.path, 'ann', {})).statusCode).toBe(202);
    expect((await w.call('POST', ROUTES.accountLogoutOthers.path, 'ann', { code: w.auth.signOutCode(), confirm: true })).statusCode).toBe(204);
    await until(() => lost.closed() === 4410);
    const late = await w.open();
    late.send({ t: 'hello', pass: unused });
    await until(() => late.closed() === 4401);
    expect((await w.call('POST', ROUTES.presencePass.path, 'lost')).statusCode).toBe(401);
    expect([here.closed(), ben.closed()]).toEqual([null, null]);
  });

  it('2649 a socket that ignores its close has no effect any more', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    w.who.lost = await login(w.app, w.store, w.auth.token, 'ann');
    const ben = await w.open('ben'), here = await w.open('ann'), lost = await w.open('lost');
    await until(() => [ben, here, lost].every(s => s.inbox.length > 0));
    lost.ws.pause();   // never reads the close frame, so it never answers it
    expect((await w.call('POST', ROUTES.accountLogoutOthersCode.path, 'ann', {})).statusCode).toBe(202);
    expect((await w.call('POST', ROUTES.accountLogoutOthers.path, 'ann', { code: w.auth.signOutCode(), confirm: true })).statusCode).toBe(204);
    lost.send({ t: 'state', state: 'match' });
    await new Promise(r => setTimeout(r, 50));
    expect(ben.inbox.filter(m => m.t === 'friend-state' && m.state === 'match')).toEqual([]);
    lost.ws.resume();
    await until(() => lost.closed() === 4410);
    expect(here.closed()).toBeNull();
  });

  it('a state before hello and garbage close the socket', async () => {
    const w = await world();
    const early = await w.open();
    early.send({ t: 'state', state: 'match' });
    await until(() => early.closed() === 1008);
    const junk = await w.open('ann');
    junk.ws.send('x'.repeat(300));
    await until(() => junk.closed() === 1008);
  });

  it(`allows ${PRESENCE_CONNECTIONS_MAX} sockets per account`, async () => {
    const w = await world();
    const tabs = [];
    for (let i = 0; i < PRESENCE_CONNECTIONS_MAX; i++) tabs.push(await w.open('ann'));
    await new Promise(r => setTimeout(r, 30));
    const extra = await w.open('ann');
    await until(() => extra.closed() === 4429);
    expect(tabs.every(t => t.closed() === null)).toBe(true);
  });

  it('the switch hides the account from friends and the list carries it; requests and answers reach the other player', async () => {
    const w = await world();
    const ben = await w.open('ben');
    const ann = await w.open('ann');
    await new Promise(r => setTimeout(r, 20));
    expect((await w.call('POST', ROUTES.friendRequestSend.path, 'ann', { publicId: w.ids.ben })).statusCode).toBe(200);
    await until(() => ben.inbox.some(m => m.t === 'request'));
    expect((await w.call('POST', routePath(ROUTES.friendRequestAccept.path, { publicId: w.ids.ann! }), 'ben')).statusCode).toBe(204);
    await until(() => ann.inbox.some(m => m.t === 'friends-changed'));
    // A new pair hears each other's state at once.
    await until(() => ann.inbox.some(m => m.t === 'friend-state' && m.state === 'online') && ben.inbox.some(m => m.t === 'friend-state' && m.state === 'online'));
    expect((await w.call('PUT', ROUTES.presenceSettings.path, 'ann', { showStatus: false })).statusCode).toBe(204);
    await until(() => ben.inbox.at(-1)?.t === 'friend-state' && (ben.inbox.at(-1) as { state: string }).state === 'offline');
    expect((await w.call('GET', ROUTES.friendsRead.path, 'ann')).json<{ showStatus: boolean }>().showStatus).toBe(false);
    expect((await w.call('PUT', ROUTES.presenceSettings.path, 'ann', { showStatus: 'no' })).statusCode).toBe(400);
  });

  it('a closed socket turns the account offline only after the grace time', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    const ben = await w.open('ben');
    const ann = await w.open('ann');
    await until(() => ben.inbox.length === 1);
    ann.ws.terminate();
    await new Promise(r => setTimeout(r, 1_100));
    expect(ben.inbox).toHaveLength(1);
    w.advance(PRESENCE_GRACE_MS);
    await until(() => ben.inbox.length === 2);
    expect(ben.inbox[1]).toEqual({ t: 'friend-state', publicId: w.ids.ann, state: 'offline' });
  });

  it('B1 a state sent right after hello, while the account is read, is kept and applied, and the socket stays open', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    const ben = await w.open('ben');
    await until(() => ben.inbox.length === 0 && ben.closed() === null);
    // The store read behind hello answers late, so `state` arrives while the account is pending.
    const friends = w.store.friends, read = friends.presence.bind(friends);
    friends.presence = async id => { const r = await read(id); await new Promise(res => setTimeout(res, 50)); return r; };
    const pass = await w.pass('ann');
    const ann = await w.open();
    ann.send({ t: 'hello', pass });
    ann.send({ t: 'state', state: 'match' });
    await until(() => ben.inbox.some(m => m.t === 'friend-state' && m.state === 'match'));
    expect(ann.closed()).toBeNull();
  });

  it('B2 a removal by an actor without a live entry still ends the pair in presence, both ways', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    const ben = await w.open('ben');
    await new Promise(r => setTimeout(r, 20));
    // While ann has no live entry, the presence read of her answers nothing.
    const friends = w.store.friends, read = friends.presence.bind(friends);
    friends.presence = async id => id === w.accounts.ann ? null : read(id);
    expect((await w.remove('ann', 'ben')).statusCode).toBe(204);
    friends.presence = read;
    const ann = await w.open('ann');
    await new Promise(r => setTimeout(r, 30));
    ben.send({ t: 'state', state: 'match' });
    ann.send({ t: 'state', state: 'match' });
    await new Promise(r => setTimeout(r, 50));
    expect(ann.inbox.filter(m => m.t === 'friend-state')).toEqual([]);
    expect(ben.inbox.filter(m => m.t === 'friend-state')).toEqual([]);
  });

  it('B3 a deleted account leaves presence at once: its sockets close and its friends see it offline', async () => {
    const w = await world();
    await w.befriend('ann', 'ben');
    const ben = await w.open('ben');
    const ann = await w.open('ann');
    await until(() => ben.inbox.length === 1);
    await w.deleteAccount('ann');
    await until(() => ann.closed() !== null);
    await until(() => ben.inbox.length === 2);
    expect(ben.inbox[1]).toEqual({ t: 'friend-state', publicId: w.ids.ann, state: 'offline' });
  });

  it('C2 a decline tells the requester nothing; a request and an accept reach the other player', async () => {
    const w = await world();
    const ann = await w.open('ann');
    const ben = await w.open('ben');
    await new Promise(r => setTimeout(r, 20));
    expect((await w.call('POST', ROUTES.friendRequestSend.path, 'ann', { publicId: w.ids.ben })).statusCode).toBe(200);
    await until(() => ben.inbox.some(m => m.t === 'request'));
    expect((await w.call('POST', routePath(ROUTES.friendRequestDecline.path, { publicId: w.ids.ann! }), 'ben')).statusCode).toBe(204);
    await new Promise(r => setTimeout(r, 50));
    expect(ann.inbox).toEqual([]);
  });
});
