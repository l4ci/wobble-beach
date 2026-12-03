import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { DEFAULT_LIMITS, loadLimits, loadPort, loadSignalBuildIds, type Limits } from '../src/config';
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
  it('loads environment overrides and rejects invalid limits', () => {
    expect(loadLimits({ BODY_LIMIT_BYTES: '1000', MAX_DOCS_PER_PUSH: '5', RATE_PER_MINUTE: '7', DEVICES_PER_HOUR_PER_IP: '2', MAX_DOCS_PER_DEVICE: '9', MAX_BYTES_PER_DEVICE: '99', MAX_DEVICES: '3', SIGNAL_CONNECTS_PER_MINUTE_PER_IP: '3' }))
      .toEqual({ ...DEFAULT_LIMITS, bodyBytes: 1000, maxDocsPerPush: 5, requestsPerMinute: 7, devicesPerHourPerIp: 2, maxDocsPerDevice: 9, maxBytesPerDevice: 99, maxDevices: 3, signalConnectsPerMinutePerIp: 3 });
    expect(loadLimits({ SIGNAL_MESSAGES_PER_MINUTE: '9', SIGNAL_JOINS_PER_MINUTE: '2', SIGNAL_QUICK_KEYS: '5', SIGNAL_QUICK_PER_IP: '4' })).toEqual({ ...DEFAULT_LIMITS, signalMessagesPerMinute: 9, signalJoinsPerMinute: 2, signalQuickKeys: 5, signalQuickPerIp: 4 });
    expect(loadLimits({ DEVICES_PER_DAY_PER_NETWORK: '25' })).toEqual({ ...DEFAULT_LIMITS, devicesPerDayPerNetwork: 25 });
    expect(loadLimits({})).toEqual(DEFAULT_LIMITS);
    expect(loadLimits({ UNUSED_DEVICE_DAYS: '7', MAX_SHARED_BYTES: '1000', SHARE_BYTES_PER_DAY_PER_IP: '500', SIGNAL_SOCKETS_PER_IP: '9' })).toEqual({ ...DEFAULT_LIMITS, unusedDeviceDays: 7, maxSharedBytes: 1000, shareBytesPerDayPerIp: 500, signalSocketsPerIp: 9 });
    expect(() => loadLimits({ MAX_DOCS_PER_PUSH: 'abc' })).toThrow(/MAX_DOCS_PER_PUSH/);
  });

  it('PORT is a TCP port or a startup error', () => {
    expect(loadPort({})).toBe(3000);
    expect(loadPort({ PORT: '8092' })).toBe(8092);
    for (const bad of ['abc', '0', '65536', '80.5', '-1', ' 80']) expect(() => loadPort({ PORT: bad })).toThrow(/PORT/);
  });
});

describe('storage quotas', () => {
  it('answers 507 for a push over the document limit, stores none of it and keeps earlier data readable', async () => {
    const a = await app({ maxDocsPerDevice: 2 });
    const auth = await register(a);
    expect((await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [streak(0), streak(1)] } })).statusCode).toBe(200);
    const over = await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [streak(2)] } });
    expect(over.statusCode).toBe(507);
    expect(over.json()).toEqual({ error: 'quota' });
    expect((await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: auth })).json().docs).toHaveLength(2);
  });

  it('answers 507 for a push over the byte limit (key plus body, 26 bytes per streak)', async () => {
    const a = await app({ maxBytesPerDevice: 110 });
    const auth = await register(a);
    expect((await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [0, 1, 2, 3].map(n => streak(n)) } })).statusCode).toBe(200);
    expect((await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [streak(4)] } })).statusCode).toBe(507);
  });

  it('answers 507 for a registration beyond the device capacity', async () => {
    const a = await app({ maxDevices: 1 });
    expect((await a.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(201);
    expect((await a.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(507);
  });
});

describe('push limits', () => {
  it('rejects a body over the byte limit with 413', async () => {
    const a = await app({ bodyBytes: 500 });
    const auth = await register(a);
    const big = { key: 'profile:x', body: { pad: 'x'.repeat(600) }, updatedAt: 1 };
    const r = await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [big] } });
    expect(r.statusCode).toBe(413);
  });

  it('rejects more than the max docs per push with 413 and stores nothing', async () => {
    const a = await app({ maxDocsPerPush: 3 });
    const auth = await register(a);
    const r = await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [1, 2, 3, 4].map(n => streak(n)) } });
    expect(r.statusCode).toBe(413);
    expect((await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: auth })).json().docs).toEqual([]);
    const ok = await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [1, 2, 3].map(n => streak(n)) } });
    expect(ok.statusCode).toBe(200);
  });

  it('lists invalid docs by key under invalid, never echoes them in rejected, and applies the valid rest', async () => {
    const a = await app();
    const auth = await register(a);
    const bad = { key: 'streak:2', body: { cur: -1, best: 0 }, updatedAt: 1 };
    const badKey = { key: 'settings:x', body: {}, updatedAt: 1 };
    const badTime = { key: 'streak:9', body: { cur: 1, best: 1 }, updatedAt: 1.5 };
    const negTime = { key: 'streak:8', body: { cur: 1, best: 1 }, updatedAt: -1 };
    const r = await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [bad, streak(3), badKey, badTime, negTime, null] } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ accepted: ['streak:3'], rejected: [], invalid: ['streak:2', 'settings:x', 'streak:9', 'streak:8'] });
  });
});

describe('pull cursor', () => {
  it('accepts a safe non-negative integer and answers 400 otherwise', async () => {
    const a = await app();
    const auth = await register(a);
    const get = (q: string) => a.inject({ method: 'GET', url: `/v3/sync${q}`, headers: auth });
    for (const ok of ['', '?since=0', `?since=${Number.MAX_SAFE_INTEGER}`]) expect((await get(ok)).statusCode).toBe(200);
    for (const bad of ['?since=1e20', '?since=9007199254740992', '?since=-1', '?since=abc', '?since=1.5', '?since=', '?since=01']) {
      expect((await get(bad)).statusCode, bad).toBe(400);
    }
  });
});

describe('rate limits', () => {
  it('GET and POST /v3/sync share one budget per device: the 61st request is 429', async () => {
    const a = await app();
    const auth = await register(a);
    const codes: number[] = [];
    for (let i = 0; i < 61; i++) {
      const r = i % 2 === 0
        ? await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: auth })
        : await a.inject({ method: 'POST', url: '/v3/sync', headers: auth, payload: { docs: [] } });
      codes.push(r.statusCode);
    }
    expect(codes.slice(0, 60).every(c => c === 200)).toBe(true);
    expect(codes[60]).toBe(429);
  });

  it('limits requests per device, not across devices', async () => {
    const a = await app({ requestsPerMinute: 3 });
    const one = await register(a);
    const two = await register(a);
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: one })).statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
    expect((await a.inject({ method: 'GET', url: '/v3/sync?since=0', headers: two })).statusCode).toBe(200);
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

describe('loadSignalBuildIds', () => {
  it('is unset by default and reads a comma-separated list', () => {
    expect(loadSignalBuildIds({})).toBeUndefined();
    expect(loadSignalBuildIds({ SIGNAL_BUILD_IDS: ' ' })).toBeUndefined();
    expect(loadSignalBuildIds({ SIGNAL_BUILD_IDS: 'aaaaaaaaaaaa, 0123456789ab' })).toEqual(['aaaaaaaaaaaa', '0123456789ab']);
  });
  it('rejects a malformed id at startup', () => {
    expect(() => loadSignalBuildIds({ SIGNAL_BUILD_IDS: 'aaaaaaaaaaaa,xyz' })).toThrow('SIGNAL_BUILD_IDS');
  });
});
