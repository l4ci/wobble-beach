import { createHash } from 'node:crypto';
import type { ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { DEFAULT_LIMITS, type Limits } from '../src/config';
import { memoryStore } from '../src/memory-store';

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; vi.useRealTimers(); });

async function start(limits?: Partial<Limits>, signal?: { now?: () => number; idleMs?: number; pingMs?: number }) {
  app = await buildApp({
    store: memoryStore(),
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => 'secret',
    limits: { ...DEFAULT_LIMITS, ...limits },
    signal,
  });
  await app.ready();
  return app;
}

/** injectWS builds the client without ws's `autoPong` (a browser always answers), so it is set here. `answersPings: false` is a peer that stays connected but never answers (a vanished network). */
async function connect(a: FastifyInstance, answersPings = true) {
  const ws: WebSocket = await a.injectWS('/signal', {}, { onInit: (w: WebSocket) => { (w as unknown as { _autoPong: boolean })._autoPong = answersPings; } });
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
async function connectSoon(a: FastifyInstance) {
  for (let i = 0; i < 50; i++) {
    try { return await connect(a); } catch { await new Promise(r => setTimeout(r, 10)); }
  }
  return connect(a);
}
const settled = async (p: Promise<unknown>, ms: number) => Promise.race([p.then(() => 'closed'), new Promise(r => setTimeout(() => r('open'), ms))]);

describe('open sockets per address', () => {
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

  it('keeps a paired, silent room open while both ends answer pings, beyond the idle time', async () => {
    let now = 0;
    const a = await start({}, { now: () => now, idleMs: 100, pingMs: 20 });
    const host = await connect(a), guest = await connect(a);
    host.send({ t: 'create' });
    const { code } = (await host.next()) as { code: string };
    guest.send({ t: 'join', code });
    await guest.next();
    await host.next();
    now += 10 * 60_000;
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
