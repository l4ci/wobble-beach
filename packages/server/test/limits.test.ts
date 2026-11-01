import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { DEFAULT_LIMITS, loadLimits, type Limits } from '../src/config';
import { memoryStore } from '../src/memory-store';

async function app(limits?: Partial<Limits>) {
  let n = 0;
  return await buildApp({
    store: memoryStore(),
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => `secret-${++n}`,
    limits: { ...DEFAULT_LIMITS, ...limits },
  });
}
async function register(a: Awaited<ReturnType<typeof app>>) {
  const r = await a.inject({ method: 'POST', url: '/devices' });
  return { authorization: `Bearer ${r.json<{ secret: string }>().secret}` };
}
const streak = (id: number, updatedAt = 1) => ({ key: `streak:${id}`, body: { cur: 1, best: 1 }, updatedAt });

describe('config', () => {
  it('defaults match the plan and env overrides them', () => {
    expect(DEFAULT_LIMITS).toEqual({ bodyBytes: 65536, maxDocsPerPush: 200, requestsPerMinute: 60, devicesPerHourPerIp: 10 });
    expect(loadLimits({ BODY_LIMIT_BYTES: '1000', MAX_DOCS_PER_PUSH: '5', RATE_PER_MINUTE: '7', DEVICES_PER_HOUR_PER_IP: '2' }))
      .toEqual({ bodyBytes: 1000, maxDocsPerPush: 5, requestsPerMinute: 7, devicesPerHourPerIp: 2 });
    expect(loadLimits({})).toEqual(DEFAULT_LIMITS);
    expect(() => loadLimits({ MAX_DOCS_PER_PUSH: 'abc' })).toThrow(/MAX_DOCS_PER_PUSH/);
  });
});

describe('push limits', () => {
  it('rejects a body over the byte limit with 413', async () => {
    const a = await app({ bodyBytes: 500 });
    const auth = await register(a);
    const big = { key: 'profile:x', body: { pad: 'x'.repeat(600) }, updatedAt: 1 };
    const r = await a.inject({ method: 'POST', url: '/sync', headers: auth, payload: { docs: [big] } });
    expect(r.statusCode).toBe(413);
  });

  it('rejects more than the max docs per push with 413 and stores nothing', async () => {
    const a = await app({ maxDocsPerPush: 3 });
    const auth = await register(a);
    const r = await a.inject({ method: 'POST', url: '/sync', headers: auth, payload: { docs: [1, 2, 3, 4].map(n => streak(n)) } });
    expect(r.statusCode).toBe(413);
    expect((await a.inject({ method: 'GET', url: '/sync?since=0', headers: auth })).json().docs).toEqual([]);
    const ok = await a.inject({ method: 'POST', url: '/sync', headers: auth, payload: { docs: [1, 2, 3].map(n => streak(n)) } });
    expect(ok.statusCode).toBe(200);
  });

  it('puts invalid docs into rejected and still applies the valid rest', async () => {
    const a = await app();
    const auth = await register(a);
    const bad = { key: 'streak:2', body: { cur: -1, best: 0 }, updatedAt: 1 };
    const badKey = { key: 'settings:x', body: {}, updatedAt: 1 };
    const badTime = { key: 'streak:9', body: { cur: 1, best: 1 }, updatedAt: 1.5 };
    const r = await a.inject({ method: 'POST', url: '/sync', headers: auth, payload: { docs: [bad, streak(3), badKey, badTime, null] } });
    expect(r.statusCode).toBe(200);
    const res = r.json<{ accepted: string[]; rejected: unknown[] }>();
    expect(res.accepted).toEqual(['streak:3']);
    expect(res.rejected).toEqual([bad, badKey, badTime]);
  });
});

describe('rate limits', () => {
  it('limits requests per device, not across devices', async () => {
    const a = await app({ requestsPerMinute: 3 });
    const one = await register(a);
    const two = await register(a);
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await a.inject({ method: 'GET', url: '/sync?since=0', headers: one })).statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
    expect((await a.inject({ method: 'GET', url: '/sync?since=0', headers: two })).statusCode).toBe(200);
  });

  it('limits POST /devices per IP', async () => {
    const a = await app({ devicesPerHourPerIp: 2 });
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) codes.push((await a.inject({ method: 'POST', url: '/devices' })).statusCode);
    expect(codes).toEqual([201, 201, 429]);
    const other = await a.inject({ method: 'POST', url: '/devices', remoteAddress: '10.9.9.9' });
    expect(other.statusCode).toBe(201);
  });
});
