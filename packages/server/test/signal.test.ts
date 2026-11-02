import { createHash } from 'node:crypto';
import type { ServerMsg } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { DEFAULT_LIMITS, type Limits } from '../src/config';
import { memoryStore } from '../src/memory-store';

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); app = undefined; });

async function start(limits?: Partial<Limits>) {
  app = await buildApp({
    store: memoryStore(),
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => 'secret',
    limits: { ...DEFAULT_LIMITS, ...limits },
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
    expect(await guest.next()).toEqual({ t: 'joined', code: (room as { code: string }).code, role: 'guest' });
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

  it('needs no device token and limits connections per IP', async () => {
    const a = await start({ signalConnectsPerMinutePerIp: 2 });
    await connect(a); await connect(a);
    await expect(connect(a)).rejects.toThrow();
  });
});
