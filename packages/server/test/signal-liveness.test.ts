import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { get as httpGet } from 'node:http';
import { createRequire } from 'node:module';
import type { ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { DEFAULT_LIMITS, type Limits } from '../src/config';
import { memoryStore } from '../src/memory-store';

// Use the WebSocket implementation owned by the Fastify plugin, without a second runtime dependency.
const require = createRequire(import.meta.url);
const SocketClient = createRequire(require.resolve('@fastify/websocket'))('ws') as typeof WebSocket;

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; vi.useRealTimers(); });

async function start(limits?: Partial<Limits>, signal?: { now?: () => number; idleMs?: number; pingMs?: number; buildIds?: readonly string[] }, addressed = false, beforeReady?: (a: FastifyInstance) => void) {
  // The server clock rides in with the signalling options here; buildApp takes it as `now`.
  const { now, ...rooms } = signal ?? {};
  app = await buildApp({
    store: memoryStore(),
    now,
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => 'secret',
    limits: { ...DEFAULT_LIMITS, ...limits },
    signal: rooms,
  });
  // injectWS has no remote address. Model separate clients at the request boundary.
  if (addressed) app.addHook('onRequest', async req => { Object.defineProperty(req, 'ip', { value: req.headers['x-test-ip'] }); });
  beforeReady?.(app);
  await app.ready();
  return app;
}

/** injectWS builds the client without ws's `autoPong` (a browser always answers), so it is set here. `answersPings: false` is a peer that stays connected but never answers (a vanished network). */
async function connect(a: FastifyInstance, answersPings = true, ip?: string) {
  const headers = ip ? { 'x-test-ip': ip } : {};
  const address = a.server.address();
  const ws = address && typeof address === 'object'
    ? new SocketClient(`ws://127.0.0.1:${address.port}/signal`, { headers, autoPong: answersPings })
    : await a.injectWS('/signal', { headers }, { onInit: (w: WebSocket) => { (w as unknown as { _autoPong: boolean })._autoPong = answersPings; } });
  if (address) await once(ws, 'open');
  const closed = new Promise<number>(resolve => ws.on('close', code => resolve(code)));
  const inbox: ServerMsg[] = [];
  const waiting: Array<(m: ServerMsg) => void> = [];
  ws.on('message', raw => { const msg = JSON.parse(String(raw)) as ServerMsg; const w = waiting.shift(); if (w) w(msg); else inbox.push(msg); });
  return {
    ws, closed,
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    next: () => new Promise<ServerMsg>(resolve => { const m = inbox.shift(); if (m) resolve(m); else waiting.push(resolve); }),
  };
}
/** The server frees a slot when it sees the close, a moment after the client did: retry the refused upgrade briefly. */
async function connectSoon(a: FastifyInstance, ip?: string) {
  for (let i = 0; i < 50; i++) {
    try { return await connect(a, true, ip); } catch { await new Promise(r => setTimeout(r, 10)); }
  }
  return connect(a, true, ip);
}
const settled = async (p: Promise<unknown>, ms: number) => Promise.race([p.then(() => 'closed'), new Promise(r => setTimeout(() => r('open'), ms))]);

describe('open sockets per address', () => {
  it('reserves per-address capacity before concurrent upgrades pass later hooks', async () => {
    const a = await start({ signalSocketsPerIp: 2 }, undefined, false, a => {
      a.addHook('preValidation', async () => { await new Promise<void>(resolve => setImmediate(resolve)); });
    });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => a.injectWS('/signal')));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(2);
    for (const r of results) if (r.status === 'rejected') expect(String(r.reason)).toContain('429');
  });

  it('returns a reservation when a later hook refuses the upgrade', async () => {
    let refuse = true;
    const a = await start({ signalSocketsPerIp: 1 }, undefined, false, a => {
      a.addHook('preValidation', async (_req, reply) => {
        if (refuse) { refuse = false; return reply.code(503).send(); }
      });
    });
    await expect(a.injectWS('/signal')).rejects.toThrow('503');
    await connect(a);
    await expect(a.injectWS('/signal')).rejects.toThrow('429');
  });

  it('does not reserve ordinary HTTP and releases malformed handshakes', async () => {
    const a = await start({ signalSocketsPerIp: 1 });
    expect((await a.inject({ url: '/signal' })).statusCode).toBe(404);
    expect((await a.inject({ method: 'HEAD', url: '/signal' })).statusCode).toBe(404);
    await a.listen({ host: '127.0.0.1', port: process.env.ROTA_PORT_BASE ? Number(process.env.ROTA_PORT_BASE) + 4 : 0 });
    const address = a.server.address();
    if (!address || typeof address === 'string') throw new Error('missing test address');
    const status = await new Promise<number | undefined>((resolve, reject) => {
      httpGet(`http://127.0.0.1:${address.port}/signal`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'invalid' } }, res => {
        res.resume(); resolve(res.statusCode);
      }).on('error', reject);
    });
    expect(status).toBe(400);
    await connectSoon(a);
  });

  it('reserves high-water capacity for addresses holding fewer than two sockets', async () => {
    const a = await start({ signalSocketsTotal: 10, signalSocketsPerIp: 50 }, undefined, true);
    for (let i = 0; i < 8; i++) await connect(a, true, '192.0.2.1');
    await expect(connect(a, true, '192.0.2.1')).rejects.toThrow('429');
    await connect(a, true, '192.0.2.2');
    await connect(a, true, '192.0.2.2');
    await expect(connect(a, true, '192.0.2.3')).rejects.toThrow('429');
  });

  it('caps an address at two under pressure, shares IPv6 /64s, and restores normal admission below the mark', async () => {
    const a = await start({ signalSocketsTotal: 10, signalSocketsPerIp: 50 }, undefined, true);
    const first = await connect(a, true, '192.0.2.1');
    for (let i = 0; i < 5; i++) await connect(a, true, '192.0.2.1');
    await connect(a, true, '2001:db8:1:2::1');
    await connect(a, true, '2001:db8:1:2::2');
    await expect(connect(a, true, '2001:db8:1:2::3')).rejects.toThrow('429');
    first.ws.terminate();
    await first.closed;
    const next = await connectSoon(a, '192.0.2.1');
    next.send({ t: 'create' });
    expect(await next.next()).toMatchObject({ t: 'room' });
    await expect(connect(a, true, '192.0.2.1')).rejects.toThrow('429');
  });

  it('shares pressure capacity across IPv6 /64s in one /56', async () => {
    const a = await start({ signalSocketsTotal: 20, signalSocketsPerIp: 50 }, undefined, true);
    for (let i = 0; i < 16; i++) await connect(a, true, '192.0.2.1');
    await connect(a, true, '2001:db8:1:1200::1');
    await connect(a, true, '2001:db8:1:12fe::1');
    await expect(connect(a, true, '2001:DB8:1:12FF::2')).rejects.toThrow('429');
    await connect(a, true, '2001:db8:1:1300::1');
    await connect(a, true, '2001:db8:1:1301::1');
  });

  it('reserves and releases IPv6 /56 slots across concurrent upgrades', async () => {
    let refuse = true;
    const a = await start({ signalSocketsPerIp: 2 }, undefined, true, a => {
      a.addHook('preValidation', async (req, reply) => {
        await new Promise<void>(resolve => setImmediate(resolve));
        if (req.headers['x-test-ip'] === '2001:db8:1:1200::1' && refuse) {
          refuse = false; return reply.code(503).send();
        }
      });
    });
    await expect(connect(a, true, '2001:db8:1:1200::1')).rejects.toThrow('503');
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => connect(a, true, `2001:db8:1:${(0x1200 + i).toString(16)}::1`)));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(2);
    for (const result of results) if (result.status === 'rejected') expect(String(result.reason)).toContain('429');
    const first = results.find(r => r.status === 'fulfilled');
    if (!first || first.status !== 'fulfilled') throw new Error('missing admitted socket');
    first.value.ws.terminate();
    await first.value.closed;
    await connectSoon(a, '2001:DB8:1:12FF::2');
    await expect(connect(a, true, '2001:db8:1:1208::3')).rejects.toThrow('429');
    await connect(a, true, '2001:db8:1:1300::1');
  });

  it('keeps a lower per-address cap under pressure', async () => {
    const a = await start({ signalSocketsTotal: 10, signalSocketsPerIp: 1 }, undefined, true);
    for (let i = 1; i <= 8; i++) await connect(a, true, `192.0.2.${i}`);
    await expect(connect(a, true, '192.0.2.1')).rejects.toThrow('429');
    await connect(a, true, '192.0.2.9');
  });

  it('refuses the upgrade beyond the cap with 429 and admits one again after another closed', async () => {
    const a = await start({ signalSocketsPerIp: 2 });
    const first = await connect(a), second = await connect(a);
    await expect(a.injectWS('/signal')).rejects.toThrow('Unexpected server response: 429');
    expect(await settled(first.closed, 20)).toBe('open');
    expect(await settled(second.closed, 20)).toBe('open');
    first.ws.terminate();
    await first.closed;
    const third = await connectSoon(a);
    third.send({ t: 'create' });
    expect(await third.next()).toMatchObject({ t: 'room' });
  });

  it('does not count a refused upgrade', async () => {
    const a = await start({ signalSocketsPerIp: 1 });
    const held = await connect(a);
    for (let i = 0; i < 3; i++) await expect(a.injectWS('/signal')).rejects.toThrow('429');
    held.ws.terminate();
    await held.closed;
    const next = await connectSoon(a);
    next.send({ t: 'create' });
    expect(await next.next()).toMatchObject({ t: 'room' });
  });
});

describe('liveness of /signal sockets', () => {
  it.each(['waiting for start', 'running', 'waiting for rematch'])(
    'keeps a linked pair %s through an idle sweep and a later match reconnect', async phase => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      let now = 0;
      const a = await start({}, { now: () => now, idleMs: 1000, pingMs: 3_600_000 });
      const host = await connect(a), guest = await connect(a);
      host.send({ t: 'create' });
      const { code } = (await host.next()) as { code: string };
      host.send({ t: 'match', running: false });
      guest.send({ t: 'join', code });
      const joined = (await guest.next()) as { seat: string };
      await host.next();
      host.send({ t: 'signal', data: { kind: 'offer', sdp: 'setup' } });
      expect(await guest.next()).toMatchObject({ t: 'signal', data: { kind: 'offer' } });
      guest.send({ t: 'signal', data: { kind: 'answer', sdp: 'setup' } });
      expect(await host.next()).toMatchObject({ t: 'signal', data: { kind: 'answer' } });
      if (phase !== 'waiting for start') host.send({ t: 'match', running: true });
      if (phase === 'waiting for rematch') host.send({ t: 'match', running: false });
      host.send({ t: 'event-info' }); // Barrier: the match declaration has arrived.
      await host.next();

      now = 10 * 60_000;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await settled(host.closed, 10)).toBe('open');
      expect(await settled(guest.closed, 10)).toBe('open');

      // Start (or rematch) after the quiet period, then lose the guest's socket.
      host.send({ t: 'match', running: true });
      host.send({ t: 'event-info' });
      await host.next();
      guest.ws.terminate();
      await guest.closed;
      expect(await host.next()).toEqual({ t: 'peer-left' });
      const stranger = await connect(a);
      stranger.send({ t: 'join', code });
      expect(await stranger.next()).toEqual({ t: 'error', code: 'full' });
      const back = await connect(a);
      back.send({ t: 'join', code, seat: joined.seat });
      expect(await back.next()).toMatchObject({ t: 'joined', code, role: 'guest', seat: joined.seat });
      expect(await host.next()).toEqual({ t: 'peer-joined' });
      host.send({ t: 'signal', data: { kind: 'offer', sdp: 'reconnect' } });
      expect(await back.next()).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'reconnect' } });
    },
  );

  it('releases two addresses holding silent self-pairs so a third address can connect', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = 0;
    const a = await start({ signalSocketsPerIp: 2, signalSocketsTotal: 4 }, { now: () => now, idleMs: 1000, pingMs: 3_600_000 }, true);
    // Real sockets complete the server's close handshake; injectWS only closes the client stream.
    await a.listen({ host: '127.0.0.1', port: process.env.ROTA_PORT_BASE ? Number(process.env.ROTA_PORT_BASE) + 3 : 0 });
    const held = [];
    for (const ip of ['192.0.2.1', '192.0.2.2']) {
      const host = await connect(a, true, ip), guest = await connect(a, true, ip);
      host.send({ t: 'create' });
      const { code } = (await host.next()) as { code: string };
      guest.send({ t: 'join', code });
      await guest.next(); await host.next();
      held.push(host, guest);
    }
    await expect(connect(a, true, '192.0.2.3')).rejects.toThrow('429');
    now = 1001;
    await vi.advanceTimersByTimeAsync(10_000);
    const states = await Promise.all(held.map(c => settled(c.closed, 200)));
    let thirdAddress = 'connected';
    try { await connectSoon(a, '192.0.2.3'); }
    catch (error) { expect(String(error)).toContain('429'); thirdAddress = '429'; }
    expect({ heldSockets: states.filter(s => s === 'open').length, thirdAddress }).toEqual({ heldSockets: 0, thirdAddress: 'connected' });
    for (const c of held) {
      expect(await c.next()).toEqual({ t: 'error', code: 'expired' });
      expect(await c.closed).toBe(1000);
    }
  });

  it.each(['running', 'relayed'] as const)('bounds quiet %s pairs across all 256 /64s of one /56 by socket count', async phase => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = 0;
    const a = await start({}, { now: () => now, idleMs: 1000, pingMs: 3_600_000 }, true);
    const held: Awaited<ReturnType<typeof connect>>[] = [];
    for (let i = 0; i < 256; i++) {
      const ip = `2001:db8:1:${(0x1200 + i).toString(16)}::1`;
      let host: Awaited<ReturnType<typeof connect>>;
      try { host = await connect(a, true, ip); }
      catch (error) { expect(String(error)).toContain('429'); continue; }
      const guest = await connect(a, true, ip);
      host.send({ t: 'create' });
      const { code } = (await host.next()) as { code: string };
      guest.send({ t: 'join', code });
      await guest.next(); await host.next();
      if (phase === 'running') {
        host.send({ t: 'match', running: true });
        host.send({ t: 'event-info' });
        await host.next();
      } else {
        host.send({ t: 'signal', data: { kind: 'offer', sdp: 'setup' } });
        expect(await guest.next()).toMatchObject({ t: 'signal' });
      }
      held.push(host, guest);
    }
    now = 10 * 60_000;
    await vi.advanceTimersByTimeAsync(10_000);
    const states = await Promise.all(held.map(c => settled(c.closed, 10)));
    expect({ admitted: held.length, retained: states.filter(s => s === 'open').length }).toEqual({ admitted: 50, retained: 50 });
    // The adjacent /56 has independent headroom; retained RTC peers still relay.
    await connect(a, true, '2001:db8:1:1300::1');
    held[0]!.send({ t: 'signal', data: { kind: 'offer', sdp: 'still linked' } });
    expect(await held[1]!.next()).toMatchObject({ t: 'signal', data: { sdp: 'still linked' } });
  });

  it('terminates a socket that stops answering pings, and tells the partner', async () => {
    const a = await start({}, { pingMs: 25 });
    const host = await connect(a), guest = await connect(a, false);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    guest.send({ t: 'join', code });
    await guest.next();
    expect(await host.next()).toEqual({ t: 'peer-joined' });
    await guest.closed;
    expect(await host.next()).toEqual({ t: 'peer-left' });
  });

  it('keeps a running paired room open while both ends answer pings, beyond the idle time', async () => {
    let now = 0;
    const a = await start({}, { now: () => now, idleMs: 100, pingMs: 20 });
    const host = await connect(a), guest = await connect(a);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    guest.send({ t: 'join', code });
    await guest.next();
    await host.next();
    host.send({ t: 'match', running: true });
    host.send({ t: 'event-info' }); // Barrier: the running declaration has arrived.
    await host.next();
    now += 10 * 60_000;
    const probe = await connect(a);
    probe.send({ t: 'create' }); // Exercise the sweep while the match is quiet.
    await probe.next();
    await new Promise(r => setTimeout(r, 150)); // several ping rounds
    expect(await settled(host.closed, 10)).toBe('open');
    expect(await settled(guest.closed, 10)).toBe('open');
    host.send({ t: 'signal', data: { kind: 'offer', sdp: 'still here' } });
    expect(await guest.next()).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'still here' } });
  });
});

describe('idle sockets without a room', () => {
  it('closes a silent socket with no room after the idle time, but not one in a room', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = 0;
    const a = await start({}, { now: () => now, idleMs: 1000, pingMs: 3_600_000 });
    const roomless = await connect(a), hosting = await connect(a), guest = await connect(a);
    hosting.send({ t: 'create' });
    const { code } = (await hosting.next()) as { code: string };
    guest.send({ t: 'join', code });
    await guest.next();
    await hosting.next();
    hosting.send({ t: 'match', running: true });
    hosting.send({ t: 'event-info' });
    await hosting.next();
    now = 999;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await settled(roomless.closed, 20)).toBe('open');
    now = 1000 + 5;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await roomless.closed).toBe(1000);
    expect(await settled(hosting.closed, 20)).toBe('open');
    expect(await settled(guest.closed, 20)).toBe('open');
  });

  it('a socket that keeps sending is not idle', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = 0;
    const a = await start({}, { now: () => now, idleMs: 1000, pingMs: 3_600_000 });
    const c = await connect(a);
    now = 900;
    c.send({ t: 'join', code: 'ZZZZ' });
    expect(await c.next()).toEqual({ t: 'error', code: 'not-found' });
    now = 1500;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await settled(c.closed, 20)).toBe('open');
  });
});

describe('total open sockets', () => {
  it('refuses the upgrade beyond the global cap even from different addresses, and admits one again after a close', async () => {
    const a = await start({ signalSocketsTotal: 2 });
    const first = await connect(a), second = await connect(a);
    await expect(a.injectWS('/signal')).rejects.toThrow('Unexpected server response: 429');
    first.ws.terminate();
    await first.closed;
    const third = await connectSoon(a);
    third.send({ t: 'create' });
    expect(await third.next()).toMatchObject({ t: 'room' });
    expect(await settled(second.closed, 20)).toBe('open');
  });
});

describe('rejoin after a dead socket', () => {
  it('frees the seat of a socket that stops answering and gives it back to its player, not to a stranger', async () => {
    const a = await start({}, { pingMs: 25 });
    const host = await connect(a);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    const guest = await connect(a, false);   // never answers pings: its network vanished
    guest.send({ t: 'join', code });
    const joined = (await guest.next()) as { seat: string };
    expect(await host.next()).toEqual({ t: 'peer-joined' });
    await guest.closed;
    expect(await host.next()).toEqual({ t: 'peer-left' });

    const stranger = await connect(a);
    stranger.send({ t: 'join', code });
    expect(await stranger.next()).toEqual({ t: 'error', code: 'full' });

    const back = await connect(a);
    back.send({ t: 'join', code, seat: joined.seat });
    expect(await back.next()).toMatchObject({ t: 'joined', code, role: 'guest', seat: joined.seat });
    expect(await host.next()).toEqual({ t: 'peer-joined' });
  });
});

describe('quick match build ids', () => {
  it('refuses a build id that is not deployed, without taking a queue slot, while a real one lists and pairs', async () => {
    const a = await start({ signalQuickKeys: 1 }, { buildIds: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'] });
    const bogus = await connect(a), first = await connect(a), second = await connect(a);
    bogus.send({ t: 'quick', build: 'cccccccccccc' });
    expect(await bogus.next()).toEqual({ t: 'error', code: 'bad-request' });
    first.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
    const room = (await first.next()) as { t: string; code: string };
    expect(room.t).toBe('room');
    second.send({ t: 'quick', build: 'aaaaaaaaaaaa' });
    expect(await second.next()).toMatchObject({ t: 'joined', code: room.code, role: 'guest' });
  });
});

describe('seat hold follows the match', () => {
  it('lets a stranger take a seat freed in the lobby, and holds it once the host says a match runs', async () => {
    const a = await start();
    const host = await connect(a);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    host.send({ t: 'match', running: false });
    const guest = await connect(a);
    guest.send({ t: 'join', code });
    await guest.next();
    await host.next();
    guest.ws.terminate();
    await guest.closed;
    expect(await host.next()).toEqual({ t: 'peer-left' });
    const other = await connect(a);
    other.send({ t: 'join', code });
    expect(await other.next()).toMatchObject({ t: 'joined', role: 'guest' });
    await host.next();
    host.send({ t: 'match', running: true });
    other.ws.terminate();
    await other.closed;
    expect(await host.next()).toEqual({ t: 'peer-left' });
    const stranger = await connect(a);
    stranger.send({ t: 'join', code });
    expect(await stranger.next()).toEqual({ t: 'error', code: 'full' });
  });
});
