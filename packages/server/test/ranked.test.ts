import { memoryWorld } from '../src/memory-world';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANONICAL_VERSION, ONLINE_LEVEL } from '@wobble/shared/match';
import { RANKED_RULES, ROUTES, parseClientMsg, parseServerMsg, type ServerMsg } from '@wobble/shared/protocol';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { authDeps, hash, joinBody, joinUrl, login, DECLARED, type Account } from './match-http';

// The ranked queue (#1330): a pass proves the account over HTTP, the signal socket pairs two passes and issues one ranked ticket.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const BUILD = 'a'.repeat(12), OTHER_BUILD = 'b'.repeat(12);
const RANKED = ROUTES.matchRankedPass.path;
/** The standard online rules, written out: what quick match plays and what a ranked ticket must carry. */
const STANDARD_RULES = { mode: 'online', turbo: false, setsMode: 1, level: ONLINE_LEVEL, custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 } };

async function setup(matches: Partial<NonNullable<AppDeps['matches']>> | null = {}) {
  let now = 10_000_000, n = 0;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, ...(matches === null ? {} : { matches: { enabled: true, newId: () => `ranked-ticket-${++n}`, sweepMs: 0, ...matches } }) } as AppDeps);
  await app.ready();
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const pass = async (a: Account, over: Record<string, unknown> = {}) => {
    const res = await post(a, RANKED, { version: CANONICAL_VERSION, declared: DECLARED, ...over });
    expect(res.statusCode).toBe(201);
    return (res.json() as { pass: string }).pass;
  };
  const connect = async () => {
    const ws: WebSocket = await app.injectWS('/signal');
    const inbox: ServerMsg[] = [], waiting: Array<(m: ServerMsg) => void> = [];
    ws.on('message', raw => { const m = JSON.parse(String(raw)) as ServerMsg; const w = waiting.shift(); if (w) w(m); else inbox.push(m); });
    return {
      ws, send: (m: unknown) => ws.send(JSON.stringify(m)),
      next: () => new Promise<ServerMsg>(resolve => { const m = inbox.shift(); if (m) resolve(m); else waiting.push(resolve); }),
    };
  };
  /** The stored row of ticket `id`, read as account `a`. */
  const stored = async (a: Account, id: string) => {
    const session = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string };
    const device = (await store.deviceBySecretHash(hash(a.bearer)))!;
    return store.matches.read({ accountId: session.accountId, sessionHash: hash(a.cookie.split('=')[1]!), now: () => now }, device, id);
  };
  return { app, store, post, pass, connect, stored, join: (a: Account, id: string) => post(a, joinUrl(id), joinBody()), advance: (ms: number) => { now += ms; }, account: (name: string) => login(app, store, auth.token, name) };
}
type Rig = Awaited<ReturnType<typeof setup>>;

/** A socket that sent `ranked` with a fresh pass of `a`. */
async function queue(r: Rig, a: Account, build = BUILD) {
  const s = await r.connect();
  s.send({ t: 'ranked', build, pass: await r.pass(a) });
  return s;
}
/** The next message of `s`, which must be a ranked error with `code`. */
const expectError = async (s: { next(): Promise<ServerMsg> }, code: string) => expect(await s.next()).toEqual({ t: 'error', code });
const ticketOf = (m: ServerMsg) => { expect(m.t).toBe('ticket'); return (m as Extract<ServerMsg, { t: 'ticket' }>).ticket; };

describe('ranked queue', () => {
  it('pairs two passes and issues one ranked ticket with the standard rules to both seats', async () => {
    const r = await setup();
    const [a, b] = [await r.account('rank-a'), await r.account('rank-b')];
    const host = await queue(r, a), guest = await queue(r, b);
    expect(await host.next()).toMatchObject({ t: 'room', code: expect.any(String), seat: expect.any(String) });
    expect(await guest.next()).toMatchObject({ t: 'joined', role: 'guest' });
    expect(await host.next()).toMatchObject({ t: 'peer-joined' });
    const t0 = ticketOf(await host.next()), t1 = ticketOf(await guest.next());
    expect([t0.side, t1.side]).toEqual([0, 1]);
    expect(t1.id).toBe(t0.id);
    expect(t0.mode).toBe('online');
    expect(t0.rules).toEqual(STANDARD_RULES);
    expect(t1.seed).toBe(t0.seed);
    const row = await r.stored(a, t0.id);
    expect(row).toMatchObject({ ranked: true, mode: 'online', rules: STANDARD_RULES });
    expect(row!.opponentAccountId).not.toBeNull();
  });
});

// The queue is keyed by build (#1471): two accounts on two builds wait apart, the same two on one build pair.
describe('ranked queue: one build per pairing', () => {
  /** The id of the first ranked ticket a rig issues (`newId` counts from 1). */
  const FIRST_TICKET = 'ranked-ticket-1';

  it('never pairs two accounts on two different builds: both wait as hosts and neither holds a ticket', async () => {
    const r = await setup();
    const [a, b] = [await r.account('build-a'), await r.account('build-b')];
    const first = await queue(r, a, BUILD), second = await queue(r, b, OTHER_BUILD);
    const [roomA, roomB] = [await first.next(), await second.next()];
    expect(roomA).toMatchObject({ t: 'room', code: expect.any(String) });
    expect(roomB).toMatchObject({ t: 'room', code: expect.any(String) });
    expect((roomB as { code: string }).code).not.toBe((roomA as { code: string }).code);
    expect(await r.stored(a, FIRST_TICKET)).toBeNull();
    expect(await r.stored(b, FIRST_TICKET)).toBeNull();
  });

  it('pairs the same two accounts on one build and issues the ticket to both', async () => {
    const r = await setup();
    const [a, b] = [await r.account('build-a'), await r.account('build-b')];
    const host = await queue(r, a, BUILD);
    expect(await host.next()).toMatchObject({ t: 'room' });
    const guest = await queue(r, b, BUILD);
    expect(await guest.next()).toMatchObject({ t: 'joined', role: 'guest' });
    expect(await host.next()).toMatchObject({ t: 'peer-joined' });
    const t0 = ticketOf(await host.next()), t1 = ticketOf(await guest.next());
    expect([t0.id, t1.id]).toEqual([FIRST_TICKET, FIRST_TICKET]);
    expect(await r.stored(a, FIRST_TICKET)).toMatchObject({ ranked: true });
    expect(await r.stored(b, FIRST_TICKET)).toMatchObject({ ranked: true });
  });
});

describe('ranked queue: refusals', () => {
  it('answers ranked-pass to a missing, forged, used, expired or revoked pass', async () => {
    const r = await setup();
    const a = await r.account('pass-a');
    const send = async (pass: string) => { const s = await r.connect(); s.send({ t: 'ranked', build: BUILD, pass }); return s; };
    await expectError(await send('forged'), 'ranked-pass');
    const used = await r.pass(a);
    expect(await (await send(used)).next()).toMatchObject({ t: 'room' });
    await expectError(await send(used), 'ranked-pass');
    const stale = await r.pass(a);
    r.advance(60_000);
    await expectError(await send(stale), 'ranked-pass');
    // a new pass revokes the account's older one
    const first = await r.pass(await r.account('pass-b')), second = await r.pass(await r.account('pass-b'));
    expect(second).not.toBe(first);
    await expectError(await send(first), 'ranked-pass');
    // a message without a pass is no ranked message at all
    const bare = await r.connect();
    bare.send({ t: 'ranked', build: BUILD });
    await expectError(bare, 'bad-request');
  });

  it('answers ranked-pass to every ranked message while matches are off', async () => {
    const r = await setup(null);
    const s = await r.connect();
    s.send({ t: 'ranked', build: BUILD, pass: 'anything' });
    await expectError(s, 'ranked-pass');
  });

  it('rejects a pass request with a foreign version or a malformed body', async () => {
    const r = await setup();
    const a = await r.account('pass-v');
    expect((await r.post(a, RANKED, { version: 'other', declared: DECLARED })).statusCode).toBe(409);
    expect((await r.post(a, RANKED, { version: CANONICAL_VERSION })).json()).toEqual({ error: 'invalid-pass-request' });
    expect((await r.app.inject({ method: 'POST', url: RANKED, headers: { origin: a.headers.origin! }, payload: {} })).statusCode).toBeGreaterThanOrEqual(401);
  });

  it('takes no playtest into Ranked: a search that names it is refused, and a pass that names the moves still gives the standard rules (#2982)', async () => {
    expect(parseClientMsg(JSON.stringify({ t: 'ranked', build: 'b', pass: 'p' }))).not.toBeNull();
    expect(parseClientMsg(JSON.stringify({ t: 'ranked', build: 'b', pass: 'p', playtest: true }))).toBeNull();
    const r = await setup(), [a, b] = [await r.account('moves-a'), await r.account('moves-b')];
    const seat = async (who: Account) => { const s = await r.connect(); s.send({ t: 'ranked', build: BUILD, pass: await r.pass(who, { playtest: true, moves: 1, rules: { ...STANDARD_RULES, moves: 1 } }) }); return s; };
    const host = await seat(a); await host.next();
    const guest = await seat(b); await guest.next();
    await host.next();
    expect(ticketOf(await host.next()).rules).toEqual(STANDARD_RULES);
    expect(ticketOf(await guest.next()).rules).toEqual(STANDARD_RULES);
  });
  it('never pairs an account with itself, on one build or across builds', async () => {
    const r = await setup();
    const a = await r.account('self');
    const first = await queue(r, a);
    expect(await first.next()).toMatchObject({ t: 'room' });
    await expectError(await queue(r, a), 'queue-full');
    await expectError(await queue(r, a, OTHER_BUILD), 'queue-full');
    // the listing is still the first one's: another account pairs with it
    const guest = await queue(r, await r.account('other'));
    expect(await guest.next()).toMatchObject({ t: 'joined', role: 'guest' });
  });

  it('keeps a ranked room closed to a stranger with its code, and open to the holder of a lost seat', async () => {
    const r = await setup();
    const [a, b] = [await r.account('code-a'), await r.account('code-b')];
    const host = await queue(r, a);
    const { code, seat } = (await host.next()) as { code: string; seat: string };
    const stranger = await r.connect();
    stranger.send({ t: 'join', code });
    await expectError(stranger, 'not-found');
    const guest = await queue(r, b);
    await guest.next(); await host.next(); await host.next(); await guest.next();
    // full: still not-found for a stranger, also with a made-up seat
    const late = await r.connect();
    late.send({ t: 'join', code, seat: 'made-up' });
    await expectError(late, 'not-found');
    host.ws.terminate();
    expect(await guest.next()).toEqual({ t: 'peer-left' });
    const wrong = await r.connect();
    wrong.send({ t: 'join', code, seat: 'made-up' });
    await expectError(wrong, 'not-found');
    const back = await r.connect();
    back.send({ t: 'join', code, seat });
    expect(await back.next()).toMatchObject({ t: 'joined', code, role: 'host', seat });
  });

  it('never lets the HTTP join route bind a ranked ticket', async () => {
    const r = await setup();
    const [a, b, c] = [await r.account('http-a'), await r.account('http-b'), await r.account('http-c')];
    const host = await queue(r, a), guest = await queue(r, b);
    await host.next(); await host.next();
    const id = ticketOf(await host.next()).id;
    await guest.next(); await guest.next();
    expect((await r.join(c, id)).statusCode).toBe(404);
    expect((await r.join(b, id)).statusCode).toBe(404);
  });

  it('closes the room and tells both seats ranked-failed when the ticket cannot be issued: a session that ended', async () => {
    const r = await setup();
    const [a, b] = [await r.account('fail-a'), await r.account('fail-b')];
    const host = await queue(r, a);
    const { code } = (await host.next()) as { code: string };
    expect((await r.post(a, ROUTES.accountLogout.path, {})).statusCode).toBe(204);
    const guest = await queue(r, b);
    expect(await guest.next()).toMatchObject({ t: 'joined' });
    expect(await host.next()).toMatchObject({ t: 'peer-joined' });
    await expectError(host, 'ranked-failed');
    await expectError(guest, 'ranked-failed');
    const probe = await r.connect();
    probe.send({ t: 'join', code });
    await expectError(probe, 'not-found');
  });

  it('answers ranked-failed to both seats when the host holds no free ticket slot (maxOpen 0)', async () => {
    const r = await setup({ limits: { maxOpenTickets: 0 } });
    const host = await queue(r, await r.account('cap-a')), guest = await queue(r, await r.account('cap-b'));
    await host.next(); await host.next(); await guest.next();
    await expectError(host, 'ranked-failed');
    await expectError(guest, 'ranked-failed');
  });
});

// A ranked pairing that fails leaves no open ticket behind (bounce 1 of #1357): issue and join are one store operation.
describe('ranked queue: a failed pairing leaves no ticket', () => {
  const ticketRequest = { version: CANONICAL_VERSION, declared: DECLARED, mode: 'online', rules: { mode: 'online', custom: STANDARD_RULES.custom, turbo: false, setsMode: 1 } };
  /** Sets profile `id` of `a`'s synced collection live, or tombstones it with `body: null`. */
  const setProfile = async (r: Rig, a: Account, id: string, live: boolean) => {
    const read = await r.app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const body = live ? { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] } : null;
    const collection = [{ key: `profile:${id}`, body, updatedAt: live ? 1 : 2 }];
    const res = read.json().device.linked
      ? await r.app.inject({ method: 'PUT', url: ROUTES.accountSavesWrite.path, headers: a.headers, payload: { collection, revision: read.json().account.revision } })
      : await r.post(a, ROUTES.accountSavesSelect.path, { local: collection, accountRevision: read.json().account?.revision ?? 0, deviceRevision: read.json().device.revision, choice: 'local' });
    expect(res.statusCode).toBe(200);
  };
  /** With one open-ticket slot, `a` can still take an ordinary ticket only while it holds no open one. */
  const holdsNoTicket = async (r: Rig, a: Account) => expect((await r.post(a, ROUTES.matchTicket.path, ticketRequest)).statusCode).toBe(201);
  const pairAndFail = async (r: Rig, a: Account, redeem: string) => {
    const host = await queue(r, a);
    expect(await host.next()).toMatchObject({ t: 'room' });
    const guest = await r.connect();
    guest.send({ t: 'ranked', build: BUILD, pass: redeem });
    expect(await guest.next()).toMatchObject({ t: 'joined' });
    expect(await host.next()).toMatchObject({ t: 'peer-joined' });
    await expectError(host, 'ranked-failed');
    await expectError(guest, 'ranked-failed');
  };

  it('the ticket holds the profile each pass named, so both seats are booked (#2886)', async () => {
    const r = await setup();
    const [a, b] = [await r.account('named-a'), await r.account('named-b')];
    await setProfile(r, a, 'p-a', true); await setProfile(r, b, 'p-b', true);
    const seat = async (who: Account, profileId: string) => { const s = await r.connect(); s.send({ t: 'ranked', build: BUILD, pass: await r.pass(who, { profileId }) }); return s; };
    const host = await seat(a, 'p-a'); await seat(b, 'p-b');
    await host.next(); await host.next();   // room, peer-joined
    expect(await r.stored(a, ticketOf(await host.next()).id)).toMatchObject({ profileId: 'p-a', opponentProfileId: 'p-b' });
  });

  it('refuses a pass for a profile id the account does not hold', async () => {
    const r = await setup({ limits: { issueJoinPerMinute: 1000 } });
    const a = await r.account('pass-profile');
    const res = await r.post(a, RANKED, { version: CANONICAL_VERSION, declared: DECLARED, profileId: 'made-up' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'unknown-profile' });
    await setProfile(r, a, 'mine', true);
    expect((await r.post(a, RANKED, { version: CANONICAL_VERSION, declared: DECLARED, profileId: 'mine' })).statusCode).toBe(201);
  });

  it('leaves the host no open ticket when the guest\'s profile is gone by the pairing (join: unknown-profile)', async () => {
    const r = await setup({ limits: { issueJoinPerMinute: 1000, maxOpenTickets: 1 } });
    const [a, b] = [await r.account('orphan-a'), await r.account('orphan-b')];
    await setProfile(r, b, 'p-b', true);
    const pass = await r.pass(b, { profileId: 'p-b' });
    await setProfile(r, b, 'p-b', false);
    await pairAndFail(r, a, pass);
    await holdsNoTicket(r, a);
  });

  it('leaves the host no open ticket when the guest\'s session ended after it took its pass', async () => {
    const r = await setup({ limits: { issueJoinPerMinute: 1000, maxOpenTickets: 1 } });
    const [a, b] = [await r.account('dead-a'), await r.account('dead-b')];
    const pass = await r.pass(b);
    expect((await r.post(b, ROUTES.accountLogout.path, {})).statusCode).toBe(204);
    await pairAndFail(r, a, pass);
    await holdsNoTicket(r, a);
  });
});

// These pins pass on the base by construction (the issue route never read a `ranked` field): they keep it that way.
describe('ranked flag: guard pins (pass on the base by construction)', () => {
  const request = (over: Record<string, unknown> = {}) => ({
    version: CANONICAL_VERSION, declared: DECLARED, mode: 'online', rules: { mode: 'online', ...{ custom: STANDARD_RULES.custom, turbo: false, setsMode: 1 } }, ...over,
  });
  const issued = async (r: Rig, a: Account, body: unknown) => {
    const res = await r.post(a, ROUTES.matchTicket.path, body);
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  };

  it('stores ranked false for a ticket request that says ranked: true, in the body or in its rules', async () => {
    const r = await setup();
    const a = await r.account('pin-a');
    for (const body of [request({ ranked: true }), request({ rules: { ...request().rules, ranked: true } }), request({ mode: 'bot', rules: { mode: 'bot', custom: STANDARD_RULES.custom, turbo: false, setsMode: 1 }, ranked: true })]) {
      expect((await r.stored(a, await issued(r, a, body)))!.ranked).toBe(false);
    }
  });

  it('stores ranked false for custom rules, quick-match and friend-room tickets, and still joins them over HTTP', async () => {
    const r = await setup();
    const [a, b] = [await r.account('pin-host'), await r.account('pin-guest')];
    const custom = { ...STANDARD_RULES.custom, on: true, points: 21 };
    for (const body of [request({ rules: { mode: 'online', custom, turbo: false, setsMode: 1 } }), request(), request({ rules: { mode: 'online', custom: STANDARD_RULES.custom, turbo: true, setsMode: 3 } })]) {
      const id = await issued(r, a, body);
      expect((await r.stored(a, id))!.ranked).toBe(false);
      expect((await r.join(b, id)).statusCode).toBe(200);
      expect((await r.stored(b, id))!.ranked).toBe(false);
    }
  });
});

describe('ranked wire contract', () => {
  it('parses a ranked message with a build and a pass of 1 to 64 characters, and nothing else', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'ranked', build: BUILD, pass: 'p', turnUser: 'u' }))).toEqual({ t: 'ranked', build: BUILD, pass: 'p', turnUser: 'u' });
    for (const bad of [{ pass: 'p' }, { build: BUILD }, { build: BUILD, pass: '' }, { build: BUILD, pass: 'x'.repeat(65) }, { build: '', pass: 'p' }, { build: BUILD, pass: 1 }]) {
      expect(parseClientMsg(JSON.stringify({ t: 'ranked', ...bad })), JSON.stringify(bad)).toBeNull();
    }
  });
  it('validates a ticket message with isMatchTicket and keeps RANKED_RULES on the online level', () => {
    expect(RANKED_RULES.level).toBe(ONLINE_LEVEL);
    const ticket = { id: 't', side: 0, mode: 'online', seed: 1, rules: RANKED_RULES, initialFrame: 0, version: 'v', expiresAt: 5, declared: DECLARED };
    expect(parseServerMsg(JSON.stringify({ t: 'ticket', ticket }))).toEqual({ t: 'ticket', ticket });
    expect(parseServerMsg(JSON.stringify({ t: 'ticket', ticket: { ...ticket, side: 2 } }))).toBeNull();
    for (const code of ['ranked-pass', 'ranked-failed']) expect(parseServerMsg(JSON.stringify({ t: 'error', code }))).toEqual({ t: 'error', code });
  });
});

/** Holds the ranked ticket issue until `release()`: the window in which a seat can leave or reconnect. `id` is the ticket it stored. */
function holdIssue(r: Rig) {
  const matches = r.store.matches, real = matches.issueRanked.bind(matches);
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }), begun = new Promise<void>(resolve => { started = resolve; });
  const held = { id: '', release: () => release(), begun };
  let first = true;
  matches.issueRanked = async (...args) => { if (first) { first = false; started(); await gate; } const res = await real(...args); if (res.kind === 'ok' && held.id === '') held.id = res.ticket.id; return res; };
  return held;
}
const tick = () => new Promise(resolve => setTimeout(resolve, 200));

describe('ranked queue: a seat that leaves while the ticket is issued (#1363)', () => {
  it('voids the ticket when a seat leaves before the issue resolves, and queues the other seat again', async () => {
    const r = await setup();
    const held = holdIssue(r);
    const [a, b, c] = [await r.account('orphan-a'), await r.account('orphan-b'), await r.account('orphan-c')];
    const host = await queue(r, a), guest = await queue(r, b);
    await host.next(); await guest.next(); await host.next();
    await held.begun;
    guest.send({ t: 'leave' });
    await expect(host.next()).resolves.toEqual({ t: 'peer-left' });
    held.release();
    // the host is listed again, and a new account pairs with it at once
    expect(await host.next()).toMatchObject({ t: 'room' });
    expect(held.id).not.toBe('');
    expect(await r.stored(a, held.id)).toMatchObject({ status: 'void', reason: 'interrupted' });
    const third = await queue(r, c);
    expect(await third.next()).toMatchObject({ t: 'joined', role: 'guest' });
    expect(await host.next()).toMatchObject({ t: 'peer-joined' });
    const t0 = ticketOf(await host.next());
    expect(t0.id).not.toBe(held.id);
    expect(await r.stored(a, t0.id)).toMatchObject({ status: 'open', ranked: true });
  });

  it('voids the ticket when a seat reconnects on a new socket during the issue', async () => {
    const r = await setup();
    const held = holdIssue(r);
    const [a, b] = [await r.account('orphan-d'), await r.account('orphan-e')];
    const host = await queue(r, a), guest = await queue(r, b);
    const { code } = (await host.next()) as { code: string };
    const { seat } = (await guest.next()) as { seat: string };
    await host.next();
    await held.begun;
    guest.ws.terminate();
    await expect(host.next()).resolves.toEqual({ t: 'peer-left' });
    const back = await r.connect();
    back.send({ t: 'join', code, seat });
    expect(await back.next()).toMatchObject({ t: 'joined' });
    await host.next();
    held.release();
    await expectError(back, 'ranked-failed');
    expect(await host.next()).toMatchObject({ t: 'room' });
    expect(await r.stored(a, held.id)).toMatchObject({ status: 'void' });
    // the open-ticket limit of the host is not charged: it queues and pairs again
    const fresh = await queue(r, await r.account('orphan-f'));
    expect(await fresh.next()).toMatchObject({ t: 'joined', role: 'guest' });
    expect(ticketOf(await host.next().then(async m => (m.t === 'peer-joined' ? host.next() : m)))).toMatchObject({ side: 0 });
  });

  it('takes a waiter off the queue when it leaves or drops before any pairing (#1363)', async () => {
    const r = await setup();
    const [a, b, c] = [await r.account('wait-a'), await r.account('wait-b'), await r.account('wait-c')];
    const first = await queue(r, a);
    expect(await first.next()).toMatchObject({ t: 'room' });
    first.send({ t: 'leave' });
    await tick();
    // the account may queue again, and the next account finds an empty queue (it waits instead of pairing with the one that left)
    const again = await queue(r, a);
    expect(await again.next()).toMatchObject({ t: 'room' });
    again.ws.terminate();
    await tick();
    const waiter = await queue(r, b);
    expect(await waiter.next()).toMatchObject({ t: 'room' });
    const other = await queue(r, c);
    expect(await other.next()).toMatchObject({ t: 'joined', role: 'guest' });
    expect(await waiter.next()).toMatchObject({ t: 'peer-joined' });
  });
});

it('3155 a failed ranked ticket reaches the log', async () => {
  const r = await setup();
  r.store.matches.issueRanked = async () => { throw Object.assign(new Error('secret detail'), { code: '53100' }); };
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const host = await queue(r, await r.account('full-a'));
  await queue(r, await r.account('full-b'));
  await vi.waitFor(() => expect(log).toHaveBeenCalledWith('ranked ticket failed: Error [53100]'));
  host.ws.close();
  log.mockRestore();
});
