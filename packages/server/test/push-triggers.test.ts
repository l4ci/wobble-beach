import { CHALLENGE_AWAY_TIMEOUT_MS, CHALLENGE_SENDS_PER_MINUTE, SIGNAL_REPLACED, type FriendsReply, CHALLENGE_TIMEOUT_MS, CUSTOM_DEFAULT, ROUTES, defaultPushSettings, TOUR_NO_SHOW_MS, TOUR_PUSH_WAIT_MS, TOUR_READY_MS, TOUR_RETURN_MS, encodeChallengeRules, routePath, type PresenceServerMsg, type PushPayload, type TourServerMsg } from '@wobble/shared';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppDeps } from '../src/app';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { memoryWorld } from '../src/memory-world';
import { createPresence, type PresenceConnection } from '../src/presence';
import { PUSH_READY_WAIT_MS } from '../src/push';
import { createRooms, HOST_AWAY_MS, HOST_ASK_MS, KEPT_ROOMS_MAX, type Member } from '../src/rooms';
import { createTournamentRooms, type TourConn } from '../src/tournament-rooms';
import { createVapidKeys } from '../src/web-push';
import { authDeps, login, type Account } from './match-http';
import { testApp } from './test-app';

const pause = (ms = 40) => new Promise(r => setTimeout(r, ms));
async function until(check: () => boolean, why = ''): Promise<void> {
  for (let i = 0; i < 400 && !check(); i++) await pause(5);
  expect(check(), why).toBe(true);
}
const browserKeys = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

/** `ann` and `ben`, signed in and published, over the real routes; the sender of pushes is a list. */
async function world({ keys = true, result = 'ok' }: { keys?: boolean; result?: 'ok' | 'failed' } = {}) {
  const clock = { t: Date.UTC(2026, 5, 15, 12) };
  const { store, auth: authStore } = memoryWorld(() => clock.t), auth = authDeps(authStore, () => clock.t);
  const sent: { to: string; payload: PushPayload }[] = [];
  const app = await testApp({ store, ...auth.deps, now: () => clock.t, push: keys ? { keys: createVapidKeys(), send: (target, payload) => { sent.push({ to: target.endpoint, payload: JSON.parse(payload) as PushPayload }); return Promise.resolve(result); } } : {} } as AppDeps);
  await app.ready();
  closers.push(() => app.close());
  const who: Record<string, Account> = {}, ids: Record<string, string> = {}, accounts: Record<string, string> = {};
  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, as: string, payload?: object) => app.inject({ method, url, headers: who[as]!.headers, ...(payload ? { payload } : {}) });
  for (const name of ['ann', 'ben']) {
    who[name] = await login(app, store, auth.token, name);
    expect((await call('PUT', ROUTES.boardEntryWrite.path, name, { profileId: `prof-${name}`, name: `Board ${name}`, country: 'DE', chosen: false })).statusCode).toBe(200);
    accounts[name] = (await call('GET', ROUTES.accountSession.path, name)).json<{ accountId: string }>().accountId;
    ids[name] = (store.boardEntries as BoardEntryStore & MemoryBoardEntries).publicIdOf(accounts[name])!;
  }
  const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
  const subscribe = (as: string, extra: object = {}) => call('PUT', ROUTES.pushSave.path, as, { endpoint: endpoint(as), ...browserKeys, lang: 'en', timeZone: 'UTC', ...extra });
  const befriend = async () => {
    expect((await call('POST', ROUTES.friendRequestSend.path, 'ann', { publicId: ids.ben })).statusCode).toBe(200);
    expect((await call('POST', routePath(ROUTES.friendRequestAccept.path, { publicId: ids.ann! }), 'ben')).statusCode).toBe(204);
    await app.push.idle();
  };
  const presence = async (as: string, team?: true) => {
    const ws = await app.injectWS('/presence'), inbox: PresenceServerMsg[] = [];
    ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as PresenceServerMsg); });
    ws.send(JSON.stringify({ t: 'hello', pass: (await call('POST', ROUTES.presencePass.path, as)).json<{ pass: string }>().pass, ...(team ? { team } : {}) }));
    await until(() => inbox.some(m => m.t === 'tour-invites'));
    return { ws, inbox, send: (m: object) => ws.send(JSON.stringify(m)), last: <T extends PresenceServerMsg['t']>(t: T) => inbox.filter((m): m is Extract<PresenceServerMsg, { t: T }> => m.t === t).at(-1) };
  };
  /** Signs `as` in again with the cookie of its old session, as the same browser does, with the address of `email`. */
  const signInAgain = async (as: string, email: string) => {
    const headers = { origin: who[as]!.headers.origin! };
    const asked = await app.inject({ method: 'POST', url: '/account/login', headers, payload: { email: `${email}@example.com` } });
    const cookie = `${who[as]!.cookie}; ${String(asked.headers['set-cookie']).split(';')[0]}`;
    const done = await app.inject({ method: 'POST', url: '/account/confirm', headers: { ...headers, 'x-wobble-confirm': '1', cookie }, payload: { token: auth.token() } });
    expect(done.statusCode).toBe(200);
  };
  return { app, store, clock, sent, ids, accounts, who, call, endpoint, subscribe, befriend, presence, signInAgain, authStore };
}

describe('3210 push and sessions', () => {
  it('moves the device to the new session when the same player signs in again, also after the old one expired', async () => {
    const w = await world();
    await w.subscribe('ann');
    const before = (await w.store.push.list(w.accounts.ann!))[0]!.sessionHash;
    w.clock.t += 20 * 86_400_000;
    await w.signInAgain('ann', 'ann');
    const rows = await w.store.push.list(w.accounts.ann!);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.sessionHash).not.toBe(before);
  });

  it('deletes the device when another player signs in on it', async () => {
    const w = await world();
    await w.subscribe('ann');
    await w.signInAgain('ann', 'ben');
    expect(await w.store.push.list(w.accounts.ann!)).toEqual([]);
    expect(await w.store.push.list(w.accounts.ben!)).toEqual([]);
  });

  it('deletes the rows on a sign-out with an expired session and answers as before', async () => {
    const w = await world();
    await w.subscribe('ann');
    w.clock.t += 400 * 86_400_000;
    expect((await w.call('POST', ROUTES.accountLogout.path, 'ann')).statusCode).toBe(401);
    expect(await w.store.push.list(w.accounts.ann!)).toEqual([]);
  });

  it('has deleted the rows when the sign-out answers, and a save beside it keeps none', async () => {
    const w = await world();
    await w.subscribe('ann');
    const save = w.store.push.save.bind(w.store.push);
    let logout: number | undefined;
    w.store.push.save = async (...args) => {
      // The sign-out runs after the admission of the save and before its row is written.
      logout = (await w.call('POST', ROUTES.accountLogout.path, 'ann')).statusCode;
      expect(await w.store.push.list(w.accounts.ann!)).toEqual([]);
      return save(...args);
    };
    expect((await w.subscribe('ann')).statusCode).toBe(401);
    expect(logout).toBe(204);
    expect(await w.store.push.list(w.accounts.ann!)).toEqual([]);
  });
});

describe('3210 the friends list', () => {
  const friendsOf = async (w: Awaited<ReturnType<typeof world>>) => (await w.call('GET', ROUTES.friendsRead.path, 'ann')).json<FriendsReply>().friends;

  it('says per friend whether an invite reaches them offline, without regard to the hour', async () => {
    const w = await world();
    await w.befriend();
    expect((await friendsOf(w))[0]).toMatchObject({ offlineInvite: false });
    await w.subscribe('ben', { timeZone: 'Pacific/Auckland' });
    let reads = 0;
    const read = w.store.push.invitable.bind(w.store.push);
    w.store.push.invitable = ids => { reads++; return read(ids); };
    expect((await friendsOf(w))[0]).toMatchObject({ offlineInvite: true });
    expect(reads).toBe(1);
    await w.subscribe('ben', { settings: { ...defaultSettings, types: { ...defaultSettings.types, invite: false } } });
    expect((await friendsOf(w))[0]).toMatchObject({ offlineInvite: false });
  });

  it('says nothing on a server without keys', async () => {
    const w = await world({ keys: false });
    await w.befriend();
    expect((await friendsOf(w))[0]).not.toHaveProperty('offlineInvite');
  });
});

describe('3210 push routes', () => {
  it('says that it is off without keys, and refuses a subscription', async () => {
    const w = await world({ keys: false });
    expect((await w.call('GET', ROUTES.pushState.path, 'ann')).json()).toEqual({ on: false });
    expect((await w.subscribe('ann')).json()).toEqual({ error: 'push-off' });
  });

  it('gives the public key, saves a device with its choices and deletes it', async () => {
    const w = await world();
    const before = (await w.call('GET', ROUTES.pushState.path, 'ann')).json<{ on: boolean; key: string; subscription?: unknown }>();
    expect([before.on, before.key.length, before.subscription]).toEqual([true, 87, undefined]);
    const saved = await w.subscribe('ann', { settings: { ...defaultSettings, quiet: false } });
    expect([saved.statusCode, saved.headers['cache-control']]).toEqual([200, 'no-store']);
    expect((await w.call('GET', ROUTES.pushState.path, 'ann')).json()).toMatchObject({ subscription: { quiet: false } });
    expect((await w.call('DELETE', ROUTES.pushDelete.path, 'ann', { endpoint: w.endpoint('ann') })).statusCode).toBe(204);
    expect(await w.store.push.list(w.accounts.ann!)).toEqual([]);
  });

  it('refuses another address, bad keys, language or zone, another origin and no session', async () => {
    const w = await world();
    for (const bad of [{ endpoint: 'https://evil.example/x' }, { endpoint: 'http://fcm.googleapis.com/x' }, { p256dh: 'abc' }, { auth: 'abc' }, { lang: 'xx' }, { timeZone: 'No/Where' }, { extra: 1 }])
      expect((await w.subscribe('ann', bad)).statusCode, JSON.stringify(bad)).toBe(400);
    expect((await w.app.inject({ method: 'GET', url: ROUTES.pushState.path })).statusCode).toBe(401);
    const foreign = await w.app.inject({ method: 'POST', url: ROUTES.pushTest.path, headers: { ...w.who.ann!.headers, origin: 'https://evil.example' }, payload: { endpoint: 'x' } });
    expect(foreign.statusCode).toBeGreaterThanOrEqual(401);
  });

  it('sends a test to the own device only, at most three a minute', async () => {
    const w = await world();
    await w.subscribe('ann');
    expect((await w.call('POST', ROUTES.pushTest.path, 'ben', { endpoint: w.endpoint('ann') })).statusCode).toBe(404);
    expect((await w.call('POST', ROUTES.pushTest.path, 'ann', { endpoint: w.endpoint('ann') })).statusCode).toBe(204);
    await w.app.push.idle();
    expect(w.sent.map(s => s.payload.type)).toEqual(['test']);
    for (let i = 0; i < 2; i++) await w.call('POST', ROUTES.pushTest.path, 'ann', { endpoint: w.endpoint('ann') });
    expect((await w.call('POST', ROUTES.pushTest.path, 'ann', { endpoint: w.endpoint('ann') })).statusCode).toBe(429);
  });

  it('forgets the device at sign-out', async () => {
    const w = await world();
    await w.subscribe('ann'); await w.subscribe('ben');
    expect((await w.call('POST', ROUTES.accountLogout.path, 'ann')).statusCode).toBe(204);
    await pause();
    expect(await w.store.push.list(w.accounts.ann!)).toEqual([]);
    expect(await w.store.push.list(w.accounts.ben!)).toHaveLength(1);
  });
});
const defaultSettings = defaultPushSettings();

describe('3210 triggers', () => {
  it('tells a friend request and its acceptance, once each', async () => {
    const w = await world();
    await w.subscribe('ann'); await w.subscribe('ben');
    await w.befriend();
    expect(w.sent.map(s => [s.to, s.payload.type, s.payload.body])).toEqual([
      [w.endpoint('ben'), 'friend-request', 'Board ann wants to be your friend.'],
      [w.endpoint('ann'), 'friend-accepted', 'Board ben accepted your request.'],
    ]);
  });

  it('keeps an invite open for a friend whose game is closed, and offers it when the game opens', async () => {
    const w = await world();
    await w.befriend(); await w.subscribe('ben');
    const ann = await w.presence('ann');
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => !!ann.last('challenge-pending'));
    const pending = ann.last('challenge-pending')!;
    expect(pending.expiresAt - pending.serverTime).toBe(CHALLENGE_AWAY_TIMEOUT_MS);
    await w.app.push.idle();
    expect(w.sent.map(s => s.payload)).toEqual([{ type: 'invite', title: 'Friend challenge', body: 'Board ann challenges you.', url: '/#push=invite' }]);
    w.clock.t += 60_000;
    const ben = await w.presence('ben');
    await until(() => !!ben.last('challenge-offer'));
    expect(ben.last('challenge-offer')!.id).toBe(pending.id);
    ben.send({ t: 'challenge-answer', id: pending.id, accept: true });
    await until(() => !!ben.last('challenge-accepted') && !!ann.last('challenge-accepted'));
  });

  it('3248 names 2v2 in the message and offers the invite to the game that opens', async () => {
    const w = await world();
    await w.befriend(); await w.subscribe('ben');
    const ann = await w.presence('ann', true);
    ann.send({ t: 'challenge-send', publicId: w.ids.ben, rules: '3201' });
    await until(() => !!ann.last('challenge-pending'));
    await w.app.push.idle();
    expect(w.sent.map(s => s.payload)).toEqual([{ type: 'invite', title: '2v2 with friends', body: 'Board ann invites you to 2v2.', url: '/#push=invite' }]);
    const ben = await w.presence('ben', true);
    await until(() => !!ben.last('challenge-offer'));
    expect(ben.last('challenge-offer')!.rules).toBe('3201');
  });

  it('sends one invite message per pair while the invite to an open game works as before', async () => {
    const w = await world();
    await w.befriend(); await w.subscribe('ben');
    const ann = await w.presence('ann');
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => !!ann.last('challenge-pending'));
    ann.send({ t: 'challenge-cancel', id: ann.last('challenge-pending')!.id });
    await until(() => !!ann.last('challenge-ended'));
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => !!ann.last('challenge-error'));
    await w.app.push.idle();
    expect(w.sent.filter(s => s.payload.type === 'invite')).toHaveLength(1);
    const ben = await w.presence('ben');
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => !!ben.last('challenge-offer'));
  });

  it('counts the invite limit before it reads anything for a friend who is away', async () => {
    const w = await world();
    await w.befriend();
    const ann = await w.presence('ann');
    let reads = 0;
    const read = w.store.friends.accountByPublicId.bind(w.store.friends);
    w.store.friends.accountByPublicId = id => { reads++; return read(id); };
    for (let i = 0; i < CHALLENGE_SENDS_PER_MINUTE + 3; i++) ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => ann.inbox.filter(m => m.t === 'challenge-error').length === CHALLENGE_SENDS_PER_MINUTE + 3);
    expect(reads).toBe(CHALLENGE_SENDS_PER_MINUTE);
  });

  it('refuses the invite to a friend who is closed and gets no message, as before', async () => {
    const w = await world();
    await w.befriend();
    const ann = await w.presence('ann');
    ann.send({ t: 'challenge-send', publicId: w.ids.ben });
    await until(() => !!ann.last('challenge-error'));
    expect(ann.last('challenge-error')!.reason).toBe('unavailable');
  });

  it('tells the host of a room that somebody joined it', async () => {
    const w = await world();
    await w.subscribe('ann');
    const socket = async () => {
      const ws = await w.app.injectWS('/signal'), inbox: Record<string, unknown>[] = [];
      ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as Record<string, unknown>); });
      return { inbox, send: (m: object) => ws.send(JSON.stringify(m)) };
    };
    const host = await socket(), guest = await socket();
    host.send({ t: 'create' });
    await until(() => host.inbox.some(m => m.t === 'room'));
    const room = host.inbox.find(m => m.t === 'room')!;
    expect((await w.call('POST', ROUTES.pushHosting.path, 'ann', { seat: room.seat as string })).statusCode).toBe(204);
    guest.send({ t: 'join', code: room.code });
    await until(() => w.sent.length > 0);
    expect(w.sent[0]!.payload).toMatchObject({ type: 'ready', url: '/#push=ready' });
  });

  it('keeps the room of a host who can be told, tells them of a guest and not of one who comes back', async () => {
    const w = await world();
    await w.subscribe('ann', { settings: { ...defaultSettings, quiet: false } });
    const socket = async () => {
      const ws = await w.app.injectWS('/signal'), inbox: Record<string, unknown>[] = [];
      ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as Record<string, unknown>); });
      return { ws, inbox, send: (m: object) => ws.send(JSON.stringify(m)), find: (t: string) => inbox.find(m => m.t === t) };
    };
    const host = await socket();
    host.send({ t: 'create' });
    await until(() => !!host.find('room'));
    const { code, seat } = host.find('room') as { code: string; seat: string };
    expect((await w.call('POST', ROUTES.pushHosting.path, 'ann', { seat })).statusCode).toBe(204);
    host.ws.terminate();
    await pause();
    const guest = await socket();
    guest.send({ t: 'join', code });
    await until(() => !!guest.find('joined'));
    const first = guest.find('joined') as { seat: string };
    expect(first).toMatchObject({ role: 'guest', peer: false, wait: PUSH_READY_WAIT_MS });
    expect(w.sent.map(m => m.payload.type)).toEqual(['ready']);
    // A guest who names the seat comes back: no message, and only the time that is left.
    guest.ws.terminate();
    await pause();
    w.clock.t += 60_000;
    const back = await socket();
    back.send({ t: 'join', code, seat: first.seat });
    await until(() => !!back.find('joined'));
    expect(back.find('joined')).toMatchObject({ role: 'guest', wait: PUSH_READY_WAIT_MS - 60_000 });
    await w.app.push.idle();
    expect(w.sent).toHaveLength(1);
    const again = await socket();
    again.send({ t: 'join', code, seat });
    await until(() => !!again.find('joined'));
    expect(again.find('joined')).toMatchObject({ role: 'host', peer: true });
    await until(() => !!back.find('peer-joined'));
  });

  it('turns a new guest away as before when no message goes out', async () => {
    const w = await world({ result: 'failed' });
    await w.subscribe('ann', { settings: { ...defaultSettings, quiet: false } });
    const socket = async () => {
      const ws = await w.app.injectWS('/signal'), inbox: Record<string, unknown>[] = [];
      ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as Record<string, unknown>); });
      return { ws, inbox, send: (m: object) => ws.send(JSON.stringify(m)), find: (t: string) => inbox.find(m => m.t === t) };
    };
    const host = await socket();
    host.send({ t: 'create' });
    await until(() => !!host.find('room'));
    const { code, seat } = host.find('room') as { code: string; seat: string };
    await w.call('POST', ROUTES.pushHosting.path, 'ann', { seat });
    host.ws.terminate();
    await pause();
    const guest = await socket();
    guest.send({ t: 'join', code });
    await until(() => !!guest.find('error'));
    expect(guest.find('error')).toMatchObject({ code: 'not-found' });
    expect(guest.find('joined')).toBeUndefined();
  });
});

/** A registry with two friends; `ann` is connected. */
function registry() {
  const clock = { t: 0 };
  const rooms = createRooms({ now: () => clock.t, idleMs: 600_000 });
  const presence = createPresence({ now: () => clock.t, rooms });
  const conn = () => { const got: PresenceServerMsg[] = []; return { got, send: (m: PresenceServerMsg) => { got.push(m); } } satisfies PresenceConnection & { got: PresenceServerMsg[] }; };
  const ann = conn();
  presence.connect({ accountId: 'ann', publicId: 'pa', friends: ['ben'], showStatus: true }, ann);
  let messages = 0;
  const invite = () => { presence.prepareChallenge('ann', ann, { t: 'challenge-send', publicId: 'pb' }, { account: 'ben', send: () => { messages++; } })!.complete(true); };
  const ben = () => { const c = conn(); presence.connect({ accountId: 'ben', publicId: 'pb', friends: ['ann'], showStatus: true }, c); return c; };
  const ended = () => ann.got.filter(m => m.t === 'challenge-ended').map(m => (m as { reason: string }).reason);
  return { clock, presence, ann, ben, invite, ended, messages: () => messages };
}

describe('3210 an invite that waits', () => {
  it('lives three minutes and then ends as unanswered', () => {
    const r = registry();
    r.invite();
    expect(r.messages()).toBe(1);
    r.clock.t = CHALLENGE_TIMEOUT_MS + 1; r.presence.sweep();
    expect(r.ended()).toEqual([]);
    r.clock.t = CHALLENGE_AWAY_TIMEOUT_MS; r.presence.sweep();
    expect(r.ended()).toEqual(['no-answer']);
  });

  it('survives a socket of the receiver that closes, and reaches the next one', () => {
    const r = registry();
    r.invite();
    const first = r.ben();
    expect(first.got.some(m => m.t === 'challenge-offer')).toBe(true);
    r.presence.disconnect('ben', first);
    expect(r.ended()).toEqual([]);
    expect(r.ben().got.some(m => m.t === 'challenge-offer')).toBe(true);
  });

  it('does not make the friend busy for another inviter until the friend arrives', () => {
    const r = registry();
    r.invite();
    const cid: PresenceServerMsg[] = [], conn: PresenceConnection = { send: m => { cid.push(m); } };
    r.presence.setFriends('ann', ['ben']);
    r.presence.connect({ accountId: 'cid', publicId: 'pc', friends: ['ben'], showStatus: true }, conn);
    r.presence.prepareChallenge('cid', conn, { t: 'challenge-send', publicId: 'pb' }, { account: 'ben', send: () => {} })!.complete(true);
    expect(cid.map(m => m.t)).toContain('challenge-pending');
    r.presence.prepareChallenge('cid', conn, { t: 'challenge-cancel', id: (cid.find(m => m.t === 'challenge-pending') as { id: string }).id });
    r.presence.connect({ accountId: 'ben', publicId: 'pb', friends: ['ann', 'cid'], showStatus: true }, { send: () => {} });
    cid.length = 0;
    r.presence.prepareChallenge('cid', conn, { t: 'challenge-send', publicId: 'pb' });
    expect(cid).toContainEqual({ t: 'challenge-error', reason: 'busy' });
  });

  it('ends when the sender leaves, the friendship ends or the friend starts a match', () => {
    const gone = registry(); gone.invite(); gone.presence.disconnect('ann', gone.ann);
    expect(gone.ended()).toEqual(['offline']);
    const removed = registry(); removed.invite(); removed.presence.setFriends('ann', []);
    expect(removed.ended()).toEqual(['unavailable']);
    const busy = registry(); busy.invite(); const ben = busy.ben(); busy.presence.report('ben', ben, 'match');
    expect(busy.ended()).toEqual(['busy']);
  });
});

class Page implements TourConn {
  got: TourServerMsg[] = [];
  send(m: TourServerMsg): void { this.got.push(structuredClone(m)); }
  close(): void {}
  get token(): string { return (this.got.find(m => m.t === 'joined') as { token: string }).token; }
}

/** A tournament of `ann` (account), `ben` (account) and two guests; `away` accounts get a message. */
function tournament(away: string[], send?: (account: string, kind: 'start' | 'turn') => Promise<boolean>) {
  const clock = { t: 1_000 };
  const told: string[] = [];
  const rooms = createTournamentRooms({
    now: () => clock.t, randomInt: () => 0, verify: () => Promise.resolve(null),
    reserve: () => ({ code: 'ABCD', hostSeat: 'h'.repeat(22), guestSeat: 'g'.repeat(22) }),
    message: (account, kind) => { told.push(`${account} ${kind}`); return send?.(account, kind) ?? Promise.resolve(away.includes(account)); },
  });
  const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
  const who = (account: string | null, name: string) => ({ account, device: name, address: name });
  const host = new Page(), pages = { ann: host, ben: new Page() };
  rooms.create(host, who('ann', 'ann'), look('ann'), { places: 4, rules: encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })! });
  rooms.join(pages.ben, who('ben', 'ben'), look('ben'), host.token);
  // Two guests fill the room: they have no account and get no message.
  const cid = new Page();
  rooms.join(cid, who(null, 'cid'), look('cid'), host.token);
  rooms.join(new Page(), who(null, 'dan'), look('dan'), host.token);
  const pass = async (ms: number) => { for (const end = clock.t + ms; clock.t < end;) { clock.t = Math.min(end, clock.t + 1000); rooms.sweep(); await Promise.resolve(); } };
  const mine = (player: number) => {
    const bracket = host.got.filter(m => m.t === 'bracket').at(-1) as Extract<TourServerMsg, { t: 'bracket' }>;
    const side = bracket.seeds.indexOf(player);
    return bracket.matches[Math.floor(side / 2)]!;
  };
  return { clock, rooms, pages, cid, told, pass, mine };
}

describe('3210 tournament', () => {
  it('sends one message at the start and one per later match', async () => {
    const t = tournament(['ann', 'ben']);
    t.rooms.receive(t.pages.ann, { t: 'start' });
    expect(t.told).toEqual(['ann start', 'ben start']);
    // One player of each first-round match presses Ready, so the final is the next turn of both.
    t.rooms.receive(t.pages.ben, { t: 'ready', match: 0 });
    t.rooms.receive(t.cid, { t: 'ready', match: 1 });
    await t.pass(TOUR_PUSH_WAIT_MS + 1_000);
    expect(t.told.slice(2)).toContain('ben turn');
    expect(new Set(t.told).size).toBe(t.told.length);
  });

  it('waits three minutes for a player who is away and was sent a message', async () => {
    const t = tournament(['ben']);
    t.rooms.receive(t.pages.ann, { t: 'start' });
    t.rooms.lost(t.pages.ben);
    await t.pass(TOUR_PUSH_WAIT_MS - 1_000);
    expect(t.mine(1).st).toBe('ready');
    await t.pass(2_000);
    expect(t.mine(1).st).toBe('done');
  });

  it('gives the other player a fresh time when the one who was waited for is ready', async () => {
    const t = tournament(['ben']);
    t.rooms.receive(t.pages.ann, { t: 'start' });
    await t.pass(TOUR_PUSH_WAIT_MS - 10_000);
    // ben's opponent is ann.
    t.rooms.receive(t.pages.ben, { t: 'ready', match: 0 });
    await t.pass(TOUR_READY_MS);
    expect(t.mine(1).st).toBe('ready');
    t.rooms.receive(t.pages.ann, { t: 'ready', match: 0 });
    // A player in a running match gets no tree, only the pairing.
    expect(t.pages.ann.got.at(-1)).toMatchObject({ t: 'pair', match: 0 });
  });

  it('holds the match while the message is on its way, for a player who is long gone', async () => {
    for (const [accepted, after] of [[true, 'ready'], [false, 'done']] as const) {
      let answer: ((sent: boolean) => void) | undefined;
      const t = tournament([], (account, kind) => account === 'ben' && kind === 'start' ? new Promise<boolean>(done => { answer = done; }) : Promise.resolve(false));
      t.rooms.lost(t.pages.ben);
      t.clock.t += TOUR_RETURN_MS * 2;
      t.rooms.receive(t.pages.ann, { t: 'start' });
      await t.pass(2_000);
      expect(t.mine(1).st).toBe('ready');
      answer!(accepted);
      await t.pass(2_000);
      expect(t.mine(1).st).toBe(after);
    }
  });

  it('keeps the usual times for a player who got no message', async () => {
    const t = tournament([]);
    t.rooms.receive(t.pages.ann, { t: 'start' });
    t.rooms.lost(t.pages.ben);
    await t.pass(Math.max(TOUR_RETURN_MS, TOUR_READY_MS + TOUR_NO_SHOW_MS) + 1_000);
    expect(t.mine(1).st).toBe('done');
  });
});

describe('3210 a player with an open game at a tournament', () => {
  const tour = async (published: boolean) => {
    const w = await world();
    const rows = await w.subscribe('ann');
    expect(rows.statusCode).toBe(200);
    if (!published) w.store.friends.presence = () => Promise.resolve(null);
    const page = async (as?: string) => {
      const pass = (await w.app.inject({ method: 'POST', url: ROUTES.tournamentPass.path, ...(as ? { headers: w.who[as]!.headers } : {}) })).json<{ pass: string }>().pass;
      const ws = await w.app.injectWS('/tournament'), inbox: TourServerMsg[] = [];
      ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as TourServerMsg); });
      return { inbox, send: (m: object) => ws.send(JSON.stringify(m)), pass };
    };
    const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
    const host = await page('ann');
    host.send({ t: 'create', pass: host.pass, look: look('ann'), places: 4, rules: encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 }) });
    await until(() => host.inbox.some(m => m.t === 'joined'));
    const { token } = host.inbox.find(m => m.t === 'joined') as { token: string };
    for (const name of ['cid', 'dan']) {
      const p = await page();
      p.send({ t: 'join', pass: p.pass, look: look(name), room: token });
      await until(() => p.inbox.some(m => m.t === 'joined'));
    }
    host.send({ t: 'start' });
    await until(() => host.inbox.some(m => m.t === 'bracket'));
    await pause();
    await w.app.push.idle();
    return w.sent.map(s => s.payload.type);
  };

  it('gets no message without a published profile', async () => { expect(await tour(false)).toEqual([]); });
  it('is seen by the presence connection with one', async () => { expect(await tour(true)).toEqual(['tournament-start']); });
});

describe('3210 a seat taken by a newer connection', () => {
  const setup = () => {
    const rooms = createRooms({ now: () => 0, idleMs: 300_000 });
    const member = () => { const state = { got: [] as string[], out: 0 }; return { ...state, state, send: (m: { t: string }) => { state.got.push(m.t); }, replaced: () => { state.out++; } }; };
    const host = member(), room = rooms.create(host) as { code: string; seat: string };
    return { rooms, member, host, ...room };
  };

  it('gives the host seat the host place while the first socket is open, and leaves the guest place free', () => {
    const { rooms, member, host, code, seat } = setup();
    const second = member();
    expect(rooms.join(code, second, seat)).toMatchObject({ role: 'host', seat, peer: false });
    expect(host.state.out).toBe(1);
    expect(rooms.join(code, member())).toMatchObject({ role: 'guest', peer: true });
    expect(second.state.got).toEqual(['peer-joined']);
    rooms.leave(host);
    expect(rooms.hostSeat(code)).toBe(seat);
    expect(rooms.codeOf(second)).toBe(code);
  });

  it('does the same for the guest seat', () => {
    const { rooms, member, code } = setup();
    const guest = member(), joined = rooms.join(code, guest) as { seat: string };
    const second = member();
    expect(rooms.join(code, second, joined.seat)).toMatchObject({ role: 'guest', seat: joined.seat, peer: true });
    expect(guest.state.out).toBe(1);
    expect(rooms.codeOf(guest)).toBeUndefined();
  });

  it('closes the earlier socket with its own code', async () => {
    const w = await world();
    const socket = async () => {
      const ws = await w.app.injectWS('/signal'), inbox: Record<string, unknown>[] = [], closed: number[] = [];
      ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as Record<string, unknown>); });
      ws.on('close', c => { closed.push(c); });
      return { closed, send: (m: object) => ws.send(JSON.stringify(m)), find: (t: string) => inbox.find(m => m.t === t) };
    };
    const first = await socket();
    first.send({ t: 'create' });
    await until(() => !!first.find('room'));
    const { code, seat } = first.find('room') as { code: string; seat: string };
    const second = await socket();
    second.send({ t: 'join', code, seat });
    await until(() => first.closed.length > 0);
    expect(first.closed).toEqual([SIGNAL_REPLACED]);
    expect(second.find('joined')).toMatchObject({ role: 'host' });
  });
});

describe('3210 rooms that wait for their host', () => {
  const setup = () => {
    const clock = { t: 0 };
    const rooms = createRooms({ now: () => clock.t, idleMs: 300_000 });
    const member = () => { const got: string[] = []; return { got, send: (m: { t: string }) => { got.push(m.t); } } satisfies Member & { got: string[] }; };
    const open = (owner?: string) => {
      const host = member(), r = rooms.create(host) as { code: string; seat: string };
      if (owner) rooms.keepForHost(r.seat, owner);
      return { host, ...r };
    };
    return { clock, rooms, member, open };
  };

  it('stays ten minutes without its host, and another room goes at once', () => {
    const { clock, rooms, open } = setup();
    const kept = open('ann'), plain = open();
    rooms.leave(kept.host, true); rooms.leave(plain.host, true);
    expect(rooms.size).toBe(1);
    clock.t = HOST_AWAY_MS - 1; rooms.sweep();
    expect(rooms.size).toBe(1);
    clock.t = HOST_AWAY_MS; rooms.sweep();
    expect(rooms.size).toBe(0);
  });

  it('goes when the host leaves on purpose', () => {
    const { rooms, open } = setup();
    const kept = open('ann');
    rooms.leave(kept.host);
    expect(rooms.size).toBe(0);
  });

  it('keeps a new guest for the time that is set and gives a returning one what is left', () => {
    const { clock, rooms, open, member } = setup();
    const kept = open('ann'), guest = member();
    rooms.leave(kept.host, true);
    const joined = rooms.join(kept.code, guest) as { seat: string };
    expect(joined).toMatchObject({ role: 'guest', peer: false, hostAway: true });
    expect(rooms.awaitHost(guest, 180_000)).toBe(true);
    clock.t = 60_000;
    rooms.leave(guest, true);
    const back = member();
    expect(rooms.join(kept.code, back, joined.seat)).toMatchObject({ role: 'guest', wait: 120_000 });
    clock.t = 179_999; rooms.sweep();
    expect(back.got).toEqual([]);
    clock.t = 180_000; rooms.sweep();
    expect(back.got).toEqual(['peer-left']);
    expect(rooms.join(kept.code, member(), kept.seat)).toMatchObject({ role: 'host', seat: kept.seat, peer: false });
  });

  it('keeps a new guest only shortly while the message is not sent', () => {
    const { clock, rooms, open, member } = setup();
    const kept = open('ann'), guest = member();
    rooms.leave(kept.host, true);
    rooms.join(kept.code, guest);
    clock.t = HOST_ASK_MS; rooms.sweep();
    expect(guest.got).toEqual(['peer-left']);
  });

  it('keeps one room per owner and a bounded number in total', () => {
    const { rooms, open } = setup();
    const first = open('ann'), second = open('ann');
    rooms.leave(first.host, true);
    expect(rooms.size).toBe(1);
    rooms.leave(second.host, true);
    for (let i = 0; i < KEPT_ROOMS_MAX + 5; i++) rooms.leave(open(`owner-${i}`).host, true);
    expect(rooms.size).toBe(KEPT_ROOMS_MAX);
  });
});
