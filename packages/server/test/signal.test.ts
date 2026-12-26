import { createHash } from 'node:crypto';
import { weeklyEventAt, type ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { DEFAULT_LIMITS, type Limits } from '../src/config';

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

async function start(limits?: Partial<Limits>, signal?: { now?: () => number; idleMs?: number }, metrics?: AppDeps['metrics']) {
  // The server clock rides in with the signalling options here; buildApp takes it as `now`.
  const { now, ...rooms } = signal ?? {};
  app = await testApp({
    now,
    newSecret: () => 'secret',
    limits: { ...DEFAULT_LIMITS, ...limits },
    signal: rooms,
    metrics,
  });
  await app.ready();
  return app;
}

/** A socket plus an inbox: `next()` resolves with the next parsed server message. */
async function connect(a: FastifyInstance) {
  const ws: WebSocket = await a.injectWS('/signal');
  const inbox: ServerMsg[] = [];
  const waiting: Array<(m: ServerMsg) => void> = [];
  ws.on('message', raw => {
    const msg = JSON.parse(String(raw)) as ServerMsg;
    if (msg.t === 'watch') return;   // every running match has one (#2895): watch.test.ts
    const w = waiting.shift();
    if (w) w(msg); else inbox.push(msg);
  });
  const closed = new Promise<number>(resolve => ws.on('close', code => resolve(code)));
  return {
    ws, closed,
    send: (m: unknown) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    next: () => new Promise<ServerMsg>(resolve => { const m = inbox.shift(); if (m) resolve(m); else waiting.push(resolve); }),
  };
}

describe('GET /signal', () => {
  it('creates a room and lets a second socket join as guest', async () => {
    const a = await start();
    const host = await connect(a), guest = await connect(a);
    host.send({ t: 'create' });
    const room = await host.next();
    expect(room).toMatchObject({ t: 'room', code: expect.stringMatching(/^[A-Z2-9]{4}$/) });
    guest.send({ t: 'join', code: (room as { code: string }).code });
    expect(await guest.next()).toMatchObject({ t: 'joined', code: (room as { code: string }).code, role: 'guest', seat: expect.any(String) });
    expect(await host.next()).toEqual({ t: 'peer-joined' });
  });

  it('passes a signal to the other member only', async () => {
    const a = await start();
    const host = await connect(a), guest = await connect(a);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    guest.send({ t: 'join', code });
    await guest.next(); await host.next();
    host.send({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } });
    expect(await guest.next()).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } });
    guest.send({ t: 'signal', data: { kind: 'answer', sdp: 'v=0' } });
    expect(await host.next()).toEqual({ t: 'signal', data: { kind: 'answer', sdp: 'v=0' } });
  });

  it('answers an unknown code with not-found', async () => {
    const a = await start();
    const guest = await connect(a);
    guest.send({ t: 'join', code: 'ZZZZ' });
    expect(await guest.next()).toEqual({ t: 'error', code: 'not-found' });
  });

  it('tells the host when the guest hangs up', async () => {
    const a = await start();
    const host = await connect(a), guest = await connect(a);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    guest.send({ t: 'join', code });
    await guest.next(); await host.next();
    guest.ws.terminate();
    expect(await host.next()).toEqual({ t: 'peer-left' });
  });

  it('rejects a message over 16 KiB with too-large and closes the socket', async () => {
    const a = await start();
    const c = await connect(a);
    c.send(JSON.stringify({ t: 'signal', data: { kind: 'offer', sdp: 'x'.repeat(16 * 1024 + 1) } }));
    expect(await c.next()).toEqual({ t: 'error', code: 'too-large' });
    await c.closed;
  });

  it('rejects broken JSON and unknown shapes with bad-request and keeps the socket', async () => {
    const a = await start();
    const c = await connect(a);
    c.send('{nope');
    expect(await c.next()).toEqual({ t: 'error', code: 'bad-request' });
    c.send({ t: 'dance' });
    expect(await c.next()).toEqual({ t: 'error', code: 'bad-request' });
    c.send({ t: 'create' });
    expect(await c.next()).toMatchObject({ t: 'room' });
  });
  // 2475: every client message type refuses a top-level key outside its list. The event-info probe after it proves the
  // refusal is the answer to this message and the socket stays usable.
  const playlist = weeklyEventAt(Date.now());
  it.each([
    { t: 'create', turnUser: 'u1', playlist, name: 'Nina', lang: 'en' },
    { t: 'event-info' },
    { t: 'leave' },
    { t: 'playlist', playlist },
    { t: 'turn', turnUser: 'u1', request: 1 },
    { t: 'match', running: true },
    { t: 'join', code: 'ABCDEF', turnUser: 'u1', seat: 's1' },
    { t: 'quick', build: 'b1', turnUser: 'u1', playlist },
    { t: 'ranked', build: 'b1', pass: 'p1', turnUser: 'u1' },
    { t: 'signal', data: { kind: 'offer', sdp: 'v=0' } },
  ])('refuses $t with an unknown top-level key with bad-request', async msg => {
    const a = await start();
    const c = await connect(a);
    c.send({ ...msg, extra: 1 });
    expect(await c.next()).toEqual({ t: 'error', code: 'bad-request' });
    c.send({ t: 'event-info' });
    expect(await c.next()).toMatchObject({ t: 'event-info' });
  });

  it('needs no device token and limits connections per IP', async () => {
    const a = await start({ signalConnectsPerMinutePerIp: 2 });
    await connect(a); await connect(a);
    await expect(connect(a)).rejects.toThrow();
  });

  describe('quick match', () => {
    it('opens a room for the first seeker and seats the second as guest', async () => {
      const a = await start();
      const first = await connect(a), second = await connect(a);
      first.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      const room = (await first.next()) as { t: string; code: string };
      expect(room).toMatchObject({ t: 'room' });
      second.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      expect(await second.next()).toMatchObject({ t: 'joined', code: room.code, role: 'guest', seat: expect.any(String) });
      expect(await first.next()).toEqual({ t: 'peer-joined' });
    });

    it('rejects a build of 65 characters with bad-request', async () => {
      const a = await start();
      const c = await connect(a);
      c.send({ t: 'quick', build: 'x'.repeat(65) });
      expect(await c.next()).toEqual({ t: 'error', code: 'bad-request' });
    });

    it('lists only a build id of 12 lowercase hex characters, the client build id', async () => {
      const a = await start();
      const c = await connect(a);
      for (const build of ['x', 'abc', '0123456789abc', '0123456789AB', 'ABCDEF012345', '0123456789ag']) {
        c.send({ t: 'quick', build });
        expect(await c.next()).toEqual({ t: 'error', code: 'bad-request' });
      }
      c.send({ t: 'quick', build: '0123456789ab' });
      expect(await c.next()).toMatchObject({ t: 'room' });
    });

    it('caps the listings of one address: two succeed, the third gets queue-full, a matching build still pairs', async () => {
      const a = await start();
      const c1 = await connect(a), c2 = await connect(a), c3 = await connect(a), c4 = await connect(a);
      c1.send({ t: 'quick', build: '111111111111' });
      const room = (await c1.next()) as { code: string };
      c2.send({ t: 'quick', build: '222222222222' });
      expect(await c2.next()).toMatchObject({ t: 'room' });
      c3.send({ t: 'quick', build: '333333333333' });
      expect(await c3.next()).toEqual({ t: 'error', code: 'queue-full' });
      c4.send({ t: 'quick', build: '111111111111' });
      expect(await c4.next()).toMatchObject({ t: 'joined', code: room.code, role: 'guest', seat: expect.any(String) });
    });

    it('counts quick against the join budget together with join', async () => {
      const a = await start({ signalJoinsPerMinute: 2 });
      const c = await connect(a);
      c.send({ t: 'join', code: 'ZZZZ' });
      expect(await c.next()).toEqual({ t: 'error', code: 'not-found' });
      c.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      expect(await c.next()).toMatchObject({ t: 'room' });
      c.send({ t: 'quick', build: 'bbbbbbbbbbbb' });
      expect(await c.closed).toBe(1008);
    });

    it('closes the socket of a seeker that a later quick expired, before the timer ran', async () => {
      let now = 0;
      const a = await start({}, { now: () => now, idleMs: 1000 });
      const first = await connect(a), second = await connect(a);
      first.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      await first.next();
      now = 1000;
      second.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      expect(await second.next()).toMatchObject({ t: 'room' });
      expect(await first.closed).toBe(1000);
    });

    it('tells a lone host its room expired before closing the socket', async () => {
      let now = 0;
      const a = await start({}, { now: () => now, idleMs: 1000 });
      const host = await connect(a), other = await connect(a);
      host.send({ t: 'create' });
      await host.next();
      now = 1000;
      other.send({ t: 'create' });   // a later create sweeps the idle room
      await other.next();
      expect(await host.next()).toEqual({ t: 'error', code: 'expired' });
      expect(await host.closed).toBe(1000);
    });

    it('leaves the room flow by code unchanged', async () => {
      const a = await start();
      const host = await connect(a), guest = await connect(a);
      host.send({ t: 'create' });
      const { code } = (await host.next()) as { code: string };
      guest.send({ t: 'join', code });
      expect(await guest.next()).toMatchObject({ t: 'joined', code, role: 'guest', seat: expect.any(String) });
    });
  });

  describe('budgets of an accepted socket', () => {
    it('closes a connection that sends more messages per minute than allowed', async () => {
      const a = await start({ signalMessagesPerMinute: 3 });
      const c = await connect(a);
      for (let i = 0; i < 3; i++) c.send('{nope');
      for (let i = 0; i < 3; i++) expect(await c.next()).toEqual({ t: 'error', code: 'bad-request' });
      c.send('{nope');
      expect(await c.closed).toBe(1008);
    });

    it('closes a connection that sends more bytes per minute than allowed', async () => {
      const a = await start({ signalBytesPerMinute: 100 });
      const c = await connect(a);
      c.send(JSON.stringify({ t: 'signal', data: { kind: 'offer', sdp: 'x'.repeat(200) } }));
      expect(await c.closed).toBe(1008);
    });

    it('shares the message budget between the connections of one IP', async () => {
      const a = await start({ signalMessagesPerMinutePerIp: 4 });
      const one = await connect(a), two = await connect(a);
      one.send('{nope'); two.send('{nope'); one.send('{nope'); two.send('{nope');
      await one.next(); await two.next(); await one.next(); await two.next();
      one.send('{nope');
      expect(await one.closed).toBe(1008);
    });

    it('counts failed joins: a socket cannot guess room codes without limit', async () => {
      const a = await start({ signalJoinsPerMinute: 2 });
      const c = await connect(a);
      c.send({ t: 'join', code: 'ZZZZ' }); c.send({ t: 'join', code: 'ZZZY' });
      expect(await c.next()).toEqual({ t: 'error', code: 'not-found' });
      expect(await c.next()).toEqual({ t: 'error', code: 'not-found' });
      c.send({ t: 'join', code: 'ZZZX' });
      expect(await c.closed).toBe(1008);
    });

    it('counts joins per IP: opening more sockets does not multiply the allowance', async () => {
      const a = await start({ signalJoinsPerMinutePerIp: 3 });
      const one = await connect(a), two = await connect(a);
      one.send({ t: 'join', code: 'ZZZZ' }); two.send({ t: 'join', code: 'ZZZY' }); one.send({ t: 'join', code: 'ZZZX' });
      expect(await one.next()).toEqual({ t: 'error', code: 'not-found' });
      expect(await one.next()).toEqual({ t: 'error', code: 'not-found' });
      expect(await two.next()).toEqual({ t: 'error', code: 'not-found' });
      two.send({ t: 'join', code: 'ZZZW' });
      expect(await two.closed).toBe(1008);
    });

    it('draws quick joins from the same per-IP budget', async () => {
      const a = await start({ signalJoinsPerMinutePerIp: 2 });
      const one = await connect(a), two = await connect(a);
      one.send({ t: 'join', code: 'ZZZZ' });
      expect(await one.next()).toEqual({ t: 'error', code: 'not-found' });
      two.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      expect((await two.next()).t).toBe('room');
      one.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
      expect(await one.closed).toBe(1008);
    });

    it('does not charge other connections for one that is over budget', async () => {
      const a = await start({ signalMessagesPerMinute: 1 });
      const bad = await connect(a), good = await connect(a);
      bad.send('{nope'); bad.send('{nope');
      await bad.closed;
      good.send('{nope');
      expect(await good.next()).toEqual({ t: 'error', code: 'bad-request' });
    });
  });
});

it('224 room creation metrics count only successful allocations, with current rooms separate', async () => {
  const { memoryWorld } = await import('../src/memory-world');
  const { loadAuthPolicy } = await import('../src/auth-config');
  let time = Date.UTC(2026, 10, 3, 23, 59, 59);
  const { store, auth } = memoryWorld();
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');
  const session = { hash: hash('admin-session'), csrfHash: 'csrf', now: time, idleMs: 1000000, absoluteMs: 1000000, requestHash: 'r' };
  await auth.issue({ hash: 'link', email: 'admin@example.com', accountId: null, expiresAt: time + 1000,requestHash:'r' }, time);
  const account = (await auth.redeem('link', session))!;
  await auth.setRole(account.accountId, true);
  await auth.issue({ hash: 'again', email: 'admin@example.com', accountId: account.accountId, expiresAt: time + 1000,requestHash:'r' }, time);
  await auth.redeem('again', session);
  app = await testApp({ store, newSecret: () => 'unused', now: () => time, auth: { store: auth, policy: loadAuthPolicy({}) }, signal: { idleMs: 1000 } });
  await app.ready();
  const host = await connect(app), guest = await connect(app), quick = await connect(app), partner = await connect(app);
  host.send({ t: 'create' }); const room = await host.next() as { t: 'room'; code: string };
  host.send({ t: 'create' }); expect(await host.next()).toEqual({ t: 'error', code: 'bad-request' });
  guest.send({ t: 'join', code: 'ZZZZ' }); expect(await guest.next()).toEqual({ t: 'error', code: 'not-found' });
  guest.send({ t: 'join', code: room.code }); await guest.next(); await host.next();
  quick.send({ t: 'quick', build: '224224224224' }); await quick.next();
  partner.send({ t: 'quick', build: '224224224224' }); await partner.next(); await quick.next();
  quick.send({ t: 'match', running: true });
  quick.send({ t: 'event-info' }); // Barrier: the pair is a running match before the clock advances.
  await quick.next();
  const r = await app.inject({ url: '/admin/stats', headers: { cookie: 'wobble_session=admin-session' } });
  expect(r.statusCode).toBe(200);
  expect(r.json().rooms).toMatchObject({ current: 2, scope: 'instance', days: expect.arrayContaining([{ day: '2026-11-03', code: 1, quick: 1, coverage: 'incomplete' }]) });
  host.send({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } });
  expect(await guest.next()).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } });
  const again = await app.inject({ url: '/admin/stats', headers: { cookie: 'wobble_session=admin-session' } });
  expect(again.json().rooms.days.at(-1).code).toBe(1);
  host.send({ t: 'leave' }); expect(await guest.next()).toEqual({ t: 'peer-left' });
  guest.send({ t: 'leave' });
  host.send({ t: 'create' }); await host.next();
  time += 2000; // UTC midnight, while the previous idle code room expires.
  const after = await app.inject({ url: '/admin/stats', headers: { cookie: 'wobble_session=admin-session' } });
  expect(after.json().rooms.days.at(-2).code).toBe(2);
  expect(after.json().rooms.days.at(-1)).toEqual({ day: '2026-11-04', code: 0, quick: 0, coverage: 'complete' });
  time += 120000;
  // The running quick pair remains, while the lone recreated code room is swept.
  const expired = await app.inject({ url: '/admin/stats', headers: { cookie: 'wobble_session=admin-session' } });
  expect(expired.json().rooms.current).toBe(1);
});

it('224 metric storage never blocks code/quick admission or peer signaling during a write outage', async () => {
  const { memoryRoomMetricsStore } = await import('../src/room-metrics-store');
  const durable = memoryRoomMetricsStore();
  let release!: () => void;
  const offline = new Promise<void>(r => { release = r; });
  const a = await start(undefined, undefined, {
    store: { read: t => durable.read(t), async persist(batch) { await offline; await durable.persist(batch); } }, waitMs: 5,
  });
  try {
    const host = await connect(a), guest = await connect(a), quick = await connect(a), partner = await connect(a);
    host.send({ t: 'create' }); const room = await host.next() as { code: string };
    guest.send({ t: 'join', code: room.code });
    expect(await guest.next()).toMatchObject({ t: 'joined', code: room.code, role: 'guest', seat: expect.any(String) }); await host.next();
    host.send({ t: 'signal', data: { kind: 'offer', sdp: 'still playable' } });
    expect(await guest.next()).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'still playable' } });
    quick.send({ t: 'quick', build: 'cccccccccccc' }); const queued = await quick.next() as { code: string };
    partner.send({ t: 'quick', build: 'cccccccccccc' });
    expect(await partner.next()).toMatchObject({ t: 'joined', code: queued.code, role: 'guest', seat: expect.any(String) }); await quick.next();
    quick.send({ t: 'signal', data: { kind: 'answer', sdp: 'quick still playable' } });
    expect(await partner.next()).toEqual({ t: 'signal', data: { kind: 'answer', sdp: 'quick still playable' } });
  } finally { release(); }
});


describe('weekly event signaling', () => {
  it('probes without allocating a room and admits canonical event quick matches separately', async () => {
    const now = Date.parse('2026-11-14T12:00:00Z');
    const a = await start(undefined, { now: () => now });
    const host = await connect(a), guest = await connect(a), standard = await connect(a);
    const playlist = weeklyEventAt(now);
    host.send({ t: 'event-info' });
    expect(await host.next()).toEqual({ t: 'event-info', playlist, serverTime: now });
    host.send({ t: 'quick', build: 'abcdef123456', playlist: { ...playlist, rules: { hacked: true } } });
    expect(await host.next()).toMatchObject({ t: 'room', playlist, serverTime: now });
    standard.send({ t: 'quick', build: 'abcdef123456' });
    expect(await standard.next()).toMatchObject({ t: 'room' });
    guest.send({ t: 'quick', build: 'abcdef123456', playlist });
    expect(await guest.next()).toMatchObject({ t: 'joined', role: 'guest', playlist, serverTime: now });
    expect(await host.next()).toMatchObject({ t: 'peer-joined', playlist, serverTime: now });
  });
});


describe('event code room lifecycle over signaling', () => {
  it('reports metadata to both roles and renews both only after the match finishes', async () => {
    let now = Date.parse('2026-11-15T23:59:59Z');
    const a = await start(undefined, { now: () => now });
    const host = await connect(a), guest = await connect(a);
    const event = weeklyEventAt(now);
    host.send({ t: 'create', playlist: event });
    const room = await host.next();
    expect(room).toMatchObject({ t: 'room', playlist: event, serverTime: now });
    if (room.t !== 'room') throw new Error('Missing room');
    guest.send({ t: 'join', code: room.code });
    expect(await guest.next()).toMatchObject({ t: 'joined', playlist: event, serverTime: now });
    expect(await host.next()).toMatchObject({ t: 'peer-joined', playlist: event, serverTime: now });
    host.send({ t: 'match', running: true });
    host.send({ t: 'event-info' }); // Barrier: running was processed.
    await host.next();
    now += 1000;
    const next = weeklyEventAt(now);
    host.send({ t: 'playlist', playlist: next });
    expect(await host.next()).toEqual({ t: 'error', code: 'bad-request' });
    guest.send({ t: 'playlist', playlist: next });
    expect(await guest.next()).toEqual({ t: 'error', code: 'bad-request' });
    host.send({ t: 'match', running: false });
    host.send({ t: 'playlist', playlist: next });
    expect(await host.next()).toEqual({ t: 'playlist', playlist: next, serverTime: now });
    expect(await guest.next()).toEqual({ t: 'playlist', playlist: next, serverTime: now });
  });

  it('fails closed on malformed, unsupported, expired and future event requests', async () => {
    const now = Date.parse('2026-11-14T12:00:00Z');
    const a = await start(undefined, { now: () => now });
    const client = await connect(a);
    const event = weeklyEventAt(now);
    for (const t of ['create', 'quick']) {
      // Only quick carries a build; create refuses it as an unlisted key (#2475).
      const build = t === 'quick' ? { build: 'abcdef123456' } : {};
      for (const playlist of [null, { ...event, catalogVersion: 99 }, { ...event, eventId: 'unknown' }]) {
        client.send({ t, ...build, playlist });
        expect(await client.next()).toEqual({ t: 'error', code: 'bad-request' });
      }
      client.send({ t, ...build, playlist: weeklyEventAt(event.startsAt - 1) });
      expect(await client.next()).toEqual({ t: 'error', code: 'event-expired' });
      client.send({ t, ...build, playlist: weeklyEventAt(event.endsAt) });
      expect(await client.next()).toEqual({ t: 'error', code: 'event-unavailable' });
    }
    client.send({ t: 'create' });
    expect(await client.next()).toMatchObject({ t: 'room' });
  });

  // #2441: the scheduled version belongs to the week; a playlist with the other version is malformed, whichever side of the switch.
  it('takes the scheduled playlist after the switch and refuses the version of the other schedule', async () => {
    const now = Date.parse('2026-12-30T12:00:00Z');
    const a = await start(undefined, { now: () => now });
    const client = await connect(a);
    const event = weeklyEventAt(now);
    expect(event.catalogVersion).toBe(3);
    client.send({ t: 'create', playlist: event });
    expect(await client.next()).toMatchObject({ t: 'room' });
    client.send({ t: 'leave' });
    for (const t of ['create', 'quick']) {
      const build = t === 'quick' ? { build: 'abcdef123456' } : {};
      client.send({ t, ...build, playlist: { ...event, catalogVersion: 2 } });
      expect(await client.next()).toEqual({ t: 'error', code: 'bad-request' });
    }
  });

  it('answers a playlist of the last version 2 week at the first moment of version 3 like any expired event', async () => {
    const now = Date.parse('2026-12-28T00:00:01Z');
    const a = await start(undefined, { now: () => now });
    const client = await connect(a);
    const before = weeklyEventAt(Date.parse('2026-12-27T12:00:00Z'));
    expect(before.catalogVersion).toBe(2);
    client.send({ t: 'create', playlist: before });
    expect(await client.next()).toEqual({ t: 'error', code: 'event-expired' });
    client.send({ t: 'create', playlist: { ...weeklyEventAt(now), catalogVersion: 2 } });
    expect(await client.next()).toEqual({ t: 'error', code: 'bad-request' });
    client.send({ t: 'create', playlist: weeklyEventAt(now) });
    expect(await client.next()).toMatchObject({ t: 'room' });
  });
});
