import { createHmac } from 'node:crypto';
import type { IceServerEntry } from '@wobble/shared';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';

const turn = { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(32) };
type Reply = { t: string; code?: string; seat?: string; role?: string; ice?: IceServerEntry[] };
let app: Awaited<ReturnType<typeof buildApp>> | undefined;
afterEach(async () => { await app?.close(); app = undefined; vi.restoreAllMocks(); });
async function setup(config: Partial<AppDeps> = {}) {
  let time = 1_800_000_000_000;
  app = await buildApp({ store: memoryStore(), hashSecret: s => s, newSecret: () => 'secret', turn, signal: { now: () => time, idleMs: 60_000 }, ...config });
  await app.ready();
  const connect = async (ip = '192.0.2.1') => {
    const ws: WebSocket = await app!.injectWS('/signal', { headers: { 'x-forwarded-for': ip } });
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
  it('keeps create and unpaired turn credential-free, then delivers credentials to both paired members', async () => {
    const { connect } = await setup();
    const a = await connect(), b = await connect();
    a.send({ t: 'turn' }); expect(await a.next()).toEqual({ t: 'turn' });
    a.send({ t: 'create' }); const room = await a.next();
    expect(room).not.toHaveProperty('ice');
    a.send({ t: 'turn' }); expect(await a.next()).toEqual({ t: 'turn' });
    b.send({ t: 'join', code: room.code });
    const joined = await b.next(), peer = await a.next();
    expect(joined).toMatchObject({ t: 'joined', ice: expect.any(Array) });
    expect(peer).toMatchObject({ t: 'peer-joined', ice: expect.any(Array) });
    expect(username(peer)).not.toBe(username(joined));
    expect(joined.ice![0]!.credential).toBe(createHmac('sha1', turn.secret).update(username(joined)!).digest('base64'));
    b.send({ t: 'turn', request: 17 });
    const refresh = await b.next();
    expect(refresh).toMatchObject({ t: 'turn', request: 17 });
    expect(username(refresh)).toBe(username(joined));
    b.send({ t: 'leave' }); await a.next();
    b.send({ t: 'turn', turnUser: username(joined) }); expect(await b.next()).toEqual({ t: 'turn' });
  });

  it('echoes the request number even when no credential can be issued', async () => {
    const { connect } = await setup();
    const a = await connect();
    a.send({ t: 'turn', request: 17 });
    expect(await a.next()).toEqual({ t: 'turn', request: 17 });
  });

  it('reuses the code host hint across more than four paired rooms at one address', async () => {
    const { connect } = await setup();
    const a = await connect(), b = await connect();
    let hostUser: string | undefined, guestUser: string | undefined;
    for (let i = 0; i < 6; i++) {
      a.send({ t: 'create', turnUser: hostUser });
      const room = await a.next();
      expect(room).toMatchObject({ t: 'room', code: expect.any(String) });
      expect(room).not.toHaveProperty('ice');
      a.send({ t: 'turn', turnUser: hostUser });
      expect(await a.next()).toEqual({ t: 'turn' });
      b.send({ t: 'join', code: room.code, turnUser: guestUser });
      const guest = await b.next(), host = await a.next();
      expect(username(host)).toEqual(expect.any(String));
      expect(username(guest)).toEqual(expect.any(String));
      hostUser ??= username(host); guestUser ??= username(guest);
      expect(username(host)).toBe(hostUser);
      expect(username(guest)).toBe(guestUser);
      a.send({ t: 'leave' }); await b.next();
      b.send({ t: 'leave' });
    }
  });

  it('preserves a credential on reserved rejoin and refreshes it below half TTL', async () => {
    const { connect, advance } = await setup();
    const a = await connect(), b = await connect();
    a.send({ t: 'create' }); const room = await a.next();
    b.send({ t: 'join', code: room.code }); const joined = await b.next(); await a.next();
    expect(username(joined)).toEqual(expect.any(String));
    b.ws.terminate(); await a.next();
    const back = await connect();
    back.send({ t: 'join', code: room.code, seat: joined.seat });
    expect(username(await back.next())).toBe(username(joined)); await a.next();
    advance(1_800_001);
    back.send({ t: 'turn' });
    const refreshed = await back.next();
    expect(refreshed.t).toBe('turn'); expect(username(refreshed)).toEqual(expect.any(String));
    expect(username(refreshed)).not.toBe(username(joined));
  });

  it('accepts quick-match reuse hints and logs every capped refusal as an address-free counter', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { connect } = await setup();
    const a = await connect(), b = await connect();
    a.send({ t: 'quick', build: 'aaaaaaaaaaaa' }); await a.next();
    b.send({ t: 'quick', build: 'aaaaaaaaaaaa' }); const first = await b.next(); await a.next();
    expect(username(first)).toEqual(expect.any(String));
    a.send({ t: 'leave' }); await b.next();
    b.send({ t: 'leave' });
    b.send({ t: 'quick', build: 'aaaaaaaaaaaa', turnUser: username(first) }); await b.next();
    a.send({ t: 'quick', build: 'aaaaaaaaaaaa' }); await a.next();
    expect(username(await b.next())).toBe(username(first));
    a.send({ t: 'leave' }); await b.next(); b.send({ t: 'leave' });
    a.send({ t: 'create' }); const room = await a.next();
    b.send({ t: 'join', code: room.code }); const guest = await b.next(); await a.next();
    expect(guest).not.toHaveProperty('ice');
    b.send({ t: 'turn' }); expect(await b.next()).toEqual({ t: 'turn' });
    expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { event: 'turn-refused', reason: 'address', count: 1 },
      { event: 'turn-refused', reason: 'address', count: 2 },
    ]);
  });

  it('omits credentials when TURN is disabled while preserving old-client pairing', async () => {
    const { connect } = await setup({ turn: { urls: [], secret: '' } });
    const a = await connect(), b = await connect();
    a.send({ t: 'create' }); const room = await a.next();
    b.send({ t: 'join', code: room.code });
    expect(await b.next()).toEqual({ t: 'joined', code: room.code, role: 'guest', seat: expect.any(String) });
    expect(await a.next()).toEqual({ t: 'peer-joined' });
    b.send({ t: 'turn' }); expect(await b.next()).toEqual({ t: 'turn' });
  });
});
