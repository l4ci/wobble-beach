import { CHALLENGE_AWAY_TIMEOUT_MS, CHALLENGE_TIMEOUT_MS, CUSTOM_DEFAULT, ROUTES, TOUR_NO_SHOW_MS, TOUR_PUSH_WAIT_MS, TOUR_READY_MS, TOUR_RETURN_MS, encodeChallengeRules, routePath, type PresenceServerMsg, type PushPayload, type TourServerMsg } from '@wobble/shared';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppDeps } from '../src/app';
import type { BoardEntryStore, MemoryBoardEntries } from '../src/board-entry-store';
import { memoryWorld } from '../src/memory-world';
import { createPresence, type PresenceConnection } from '../src/presence';
import { createRooms } from '../src/rooms';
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
async function world({ keys = true }: { keys?: boolean } = {}) {
  const clock = { t: Date.UTC(2026, 5, 15, 12) };
  const { store, auth: authStore } = memoryWorld(() => clock.t), auth = authDeps(authStore, () => clock.t);
  const sent: { to: string; payload: PushPayload }[] = [];
  const app = await testApp({ store, ...auth.deps, now: () => clock.t, push: keys ? { keys: createVapidKeys(), send: (target, payload) => { sent.push({ to: target.endpoint, payload: JSON.parse(payload) as PushPayload }); return Promise.resolve('ok'); } } : {} } as AppDeps);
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
  const presence = async (as: string) => {
    const ws = await app.injectWS('/presence'), inbox: PresenceServerMsg[] = [];
    ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as PresenceServerMsg); });
    ws.send(JSON.stringify({ t: 'hello', pass: (await call('POST', ROUTES.presencePass.path, as)).json<{ pass: string }>().pass }));
    await until(() => inbox.some(m => m.t === 'tour-invites'));
    return { ws, inbox, send: (m: object) => ws.send(JSON.stringify(m)), last: <T extends PresenceServerMsg['t']>(t: T) => inbox.filter((m): m is Extract<PresenceServerMsg, { t: T }> => m.t === t).at(-1) };
  };
  return { app, store, clock, sent, ids, accounts, who, call, endpoint, subscribe, befriend, presence };
}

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
const defaultSettings = { enabled: true, types: { invite: true, ready: true, friend: true, tournament: true }, quiet: true };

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
function tournament(away: string[]) {
  const clock = { t: 1_000 };
  const told: string[] = [];
  const rooms = createTournamentRooms({
    now: () => clock.t, randomInt: () => 0, verify: () => Promise.resolve(null),
    reserve: () => ({ code: 'ABCD', hostSeat: 'h'.repeat(22), guestSeat: 'g'.repeat(22) }),
    message: (account, kind) => { told.push(`${account} ${kind}`); return Promise.resolve(away.includes(account)); },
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
    // The first round is ann against ben and cid against dan. One of each presses Ready, so the final is the next turn of both.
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

  it('keeps the usual times for a player who got no message', async () => {
    const t = tournament([]);
    t.rooms.receive(t.pages.ann, { t: 'start' });
    t.rooms.lost(t.pages.ben);
    await t.pass(Math.max(TOUR_RETURN_MS, TOUR_READY_MS + TOUR_NO_SHOW_MS) + 1_000);
    expect(t.mine(1).st).toBe('done');
  });
});
