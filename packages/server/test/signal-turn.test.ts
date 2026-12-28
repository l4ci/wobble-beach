import { createHmac } from 'node:crypto';
import type { IceServerEntry } from '@wobble/shared';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import { DEFAULT_LIMITS, TURN_REQUESTS_PER_ADDRESS } from '../src/config';

const turn = { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(32) };
type Reply = { t: string; code?: string; seat?: string; role?: string; ice?: IceServerEntry[] };
let app: Awaited<ReturnType<typeof buildApp>> | undefined;
afterEach(async () => { await app?.close(); app = undefined; vi.restoreAllMocks(); });
async function setup(config: Partial<AppDeps> = {}, addressed = true) {
  let time = 1_800_000_000_000;
  app = await testApp({ hashSecret: s => s, newSecret: () => 'secret', turn, now: () => time, signal: { idleMs: 60_000 }, ...config });
  // injectWS uses in-memory streams without addresses. Give the route independent client IPs
  // through a test-only request property; no proxy trust or production limits are changed.
  if (addressed) app.addHook('onRequest', async req => {
    Object.defineProperty(req, 'ip', { value: req.headers['x-test-ip'] });
  });
  await app.ready();
  const connect = async (ip = '192.0.2.1') => {
    const ws: WebSocket = await app!.injectWS('/signal', { headers: { 'x-test-ip': ip } });
    const inbox: Reply[] = [];
    const waiting: Array<(msg: Reply) => void> = [];
    ws.on('message', raw => { const msg = JSON.parse(String(raw)) as Reply; const next = waiting.shift(); if (next) next(msg); else inbox.push(msg); });
    return { ws, send: (msg: unknown) => ws.send(JSON.stringify(msg)), next: () => new Promise<Reply>(resolve => {
      const msg = inbox.shift();
      if (msg) { resolve(msg); return; }
      const deliver = (reply: Reply) => { clearTimeout(timer); resolve(reply); };
      const timer = setTimeout(() => { const index = waiting.indexOf(deliver); if (index >= 0) waiting.splice(index, 1); resolve({ t: 'timeout' }); }, 1000);
      waiting.push(deliver);
    }) };
  };
  return { connect, advance: (ms: number) => { time += ms; } };
}
const username = (m: Reply) => m.ice?.[0]?.username;

describe('TURN over signaling', () => {
  it('does not treat a bare TURN request as proof of a paired handshake', async () => {
    const { connect } = await setup(); const a = await connect(), b = await connect();
    a.send({ t: 'create' }); const room = await a.next();
    b.send({ t: 'join', code: room.code }); await b.next(); await a.next();
    a.send({ t: 'turn', request: 1 });
    expect(await a.next()).toEqual({ t: 'turn', request: 1 });
    a.send({ t: 'signal', data: { kind: 'ready', listener: 1 } });
    expect(await b.next()).toMatchObject({ t: 'signal', data: { kind: 'ready' } });
    a.send({ t: 'turn', request: 2 });
    expect(await a.next()).toMatchObject({ t: 'turn', request: 2, ice: expect.any(Array) });
  });
  it('gives a fresh pairing TURN on first connect: the inert ready precedes the one request', async () => {
    const { connect } = await setup(); const a = await connect(), b = await connect();
    a.send({ t: 'create' }); const room = await a.next();
    b.send({ t: 'join', code: room.code }); await b.next(); await a.next();
    b.send({ t: 'signal', data: { kind: 'ready', listener: 0 } }); await a.next();
    b.send({ t: 'turn', request: 1 });
    expect(await b.next()).toMatchObject({ t: 'turn', request: 1, ice: expect.any(Array) });
  });
  async function pair(a: Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['connect']>>, b: typeof a, quick = false) {
    a.send(quick ? { t: 'quick', build: 'aaaaaaaaaaaa' } : { t: 'create' });
    const room = await a.next();
    b.send(quick ? { t: 'quick', build: 'aaaaaaaaaaaa' } : { t: 'join', code: room.code });
    const joined = await b.next(), peer = await a.next();
    expect(joined).not.toHaveProperty('ice'); expect(peer).not.toHaveProperty('ice');
    a.send({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } }); await b.next();
    return { room, joined };
  }
  it('issues only when paired members start the handshake and revokes departed members', async () => {
    const { connect } = await setup();
    const a = await connect(), b = await connect('192.0.2.2');
    a.send({ t: 'turn' }); expect(await a.next()).toEqual({ t: 'turn' });
    const { joined } = await pair(a, b);
    a.send({ t: 'turn', request: 1 }); const host = await a.next();
    b.send({ t: 'turn', request: 2 }); const guest = await b.next();
    expect(host).toMatchObject({ t: 'turn', request: 1, ice: expect.any(Array) });
    expect(username(host)).not.toBe(username(guest));
    expect(guest.ice![0]!.credential).toBe(createHmac('sha1', turn.secret).update(username(guest)!).digest('base64'));
    b.send({ t: 'turn', request: 3 }); expect(username(await b.next())).toBe(username(guest));
    b.send({ t: 'leave' }); await a.next();
    b.send({ t: 'turn', request: 4, turnUser: username(guest) }); expect(await b.next()).toEqual({ t: 'turn', request: 4 });
    expect(joined.seat).toEqual(expect.any(String));
  });
  it('echoes a request number without exposing credentials for nonmembers', async () => {
    const { connect } = await setup(); const a = await connect();
    a.send({ t: 'turn', request: 17 }); expect(await a.next()).toEqual({ t: 'turn', request: 17 });
  });
  it('keeps the hourly request budget after short credentials expire', async () => {
    const { connect, advance } = await setup();
    const a = await connect(), b = await connect(); await pair(a, b);
    for (let i = 0; i < TURN_REQUESTS_PER_ADDRESS; i++) {
      a.send({ t: 'turn' }); expect(username(await a.next())).toEqual(expect.any(String));
      advance(14_000);
    }
    a.send({ t: 'turn' }); expect(await a.next()).toEqual({ t: 'turn', turnUnavailable: 'address' });
    advance(3_600_000);
    a.send({ t: 'turn' }); expect(username(await a.next())).toEqual(expect.any(String));
  });
  it('preserves a reserved rejoin credential only after membership is restored', async () => {
    const { connect } = await setup();
    const a = await connect(), b = await connect(); const { room, joined } = await pair(a, b);
    b.send({ t: 'turn' }); const first = await b.next();
    b.ws.terminate(); await a.next();
    const back = await connect();
    back.send({ t: 'turn', turnUser: username(first) }); expect(await back.next()).toEqual({ t: 'turn' });
    back.send({ t: 'join', code: room.code, seat: joined.seat }); await back.next(); await a.next();
    back.send({ t: 'signal', data: { kind: 'offer', sdp: 'v=0' } }); await a.next();
    back.send({ t: 'turn', turnUser: username(first) }); expect(username(await back.next())).toBe(username(first));
  });
  it('quick pairing defers issuance and reuses same-address hints only for live seats', async () => {
    const { connect } = await setup(); const a = await connect(), b = await connect();
    await pair(a, b, true);
    a.send({ t: 'turn' }); const first = await a.next();
    a.send({ t: 'leave' }); await b.next(); b.send({ t: 'leave' });
    await pair(a, b, true);
    a.send({ t: 'turn', turnUser: username(first) }); expect(username(await a.next())).toBe(username(first));
  });
  it('reports an empty global pool and logs an address-free counter', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { connect } = await setup({ limits: { ...DEFAULT_LIMITS, signalSocketsPerIp: 1000, signalConnectsPerMinutePerIp: 1000, signalJoinsPerMinutePerIp: 1000 } }, true);
    for (let i = 0; i < 50; i++) {
      const a = await connect(`192.0.2.${i * 2 + 1}`), b = await connect(`192.0.2.${i * 2 + 2}`);
      await pair(a, b);
      a.send({ t: 'turn' }); expect(username(await a.next())).toEqual(expect.any(String));
      b.send({ t: 'turn' }); expect(username(await b.next())).toEqual(expect.any(String));
    }
    const a = await connect('198.51.100.1'), b = await connect('198.51.100.2'); await pair(a, b);
    a.send({ t: 'turn', request: 9 }); expect(await a.next()).toEqual({ t: 'turn', request: 9, turnUnavailable: 'global' });
    expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([{ event: 'turn-refused', relay: 'own', reason: 'global', count: 1 }]);
  });
  it('logs which limit refused an address, without the address, and sends the client only the reason', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { connect } = await setup();
    const lines = () => log.mock.calls.map(([line]) => JSON.parse(String(line)));
    const join = async (subnet: number) => {
      const a = await connect(`2001:db8:1:12${(subnet * 2).toString(16).padStart(2, '0')}::7`), b = await connect(`2001:db8:1:12${(subnet * 2 + 1).toString(16).padStart(2, '0')}::7`);
      await pair(a, b);
      return [a, b] as const;
    };
    for (let subnet = 0; subnet < 10; subnet++) for (const seat of await join(subnet)) { seat.send({ t: 'turn' }); expect(username(await seat.next())).toEqual(expect.any(String)); }
    const [late] = await join(10);
    late.send({ t: 'turn' }); expect(await late.next()).toEqual({ t: 'turn', turnUnavailable: 'address' });
    expect(lines()).toEqual([{ event: 'turn-refused', relay: 'own', reason: 'address', limit: 'network', count: 1 }]);
    const a = await connect(), b = await connect(); await pair(a, b);
    for (let i = 0; i < TURN_REQUESTS_PER_ADDRESS; i++) { a.send({ t: 'turn' }); await a.next(); }
    a.send({ t: 'turn' }); expect(await a.next()).toEqual({ t: 'turn', turnUnavailable: 'address' });
    expect(lines()[1]).toEqual({ event: 'turn-refused', relay: 'own', reason: 'address', limit: 'requests', count: 2 });
  });
  it('keeps TURN-disabled signaling STUN-only', async () => {
    const { connect } = await setup({ turn: { urls: [], secret: '' } });
    const a = await connect(), b = await connect(); await pair(a, b);
    b.send({ t: 'turn' }); expect(await b.next()).toEqual({ t: 'turn' });
  });
});
