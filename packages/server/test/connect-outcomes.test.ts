import { afterEach, describe, expect, it, vi } from 'vitest';
import { testApp } from './test-app';
import { memoryConnectOutcomeStore, type ConnectOutcomeStore } from '../src/connect-outcome-store';
import { CONNECT_SUCCESS_PATHS, connectTimeBucket } from '@wobble/shared/protocol';
type Outcomes = Pick<ConnectOutcomeStore, 'record' | 'read'>;
const NOW = Date.UTC(2026, 11, 17, 12);
const failure = { reason: 'ice-failed', role: 'guest', elapsedMs: 15000, ice: ['checking', 'failed'], gathering: ['gathering', 'complete'],
  local: ['mdns', 'srflx'], remote: ['host'], build: '012345abcdef', browser: 'firefox' };
const success = { path: 'srflx', elapsedMs: 2500 };
const make = (store: Outcomes = memoryConnectOutcomeStore(), extra: Record<string, unknown> = {}) =>
  testApp({ hashSecret: s => s, newSecret: () => 'secret', now: () => NOW, connectOutcomes: { store }, ...extra });
const post = (a: Awaited<ReturnType<typeof make>>, url: string, payload: unknown, remoteAddress = '192.0.2.1', headers: Record<string, string> = {}) =>
  a.inject({ method: 'POST', url, payload: JSON.stringify(payload), remoteAddress, headers: { 'content-type': 'application/json', ...headers } });
afterEach(() => vi.restoreAllMocks());

describe('2581 connect-failure counts', () => {
  it('raises the daily count of the reason and time bucket, and still writes the failure line', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const store = memoryConnectOutcomeStore(), a = await make(store);
    try {
      expect((await post(a, '/connect-failures', failure)).statusCode).toBe(204);
      expect((await post(a, '/connect-failures', { ...failure, elapsedMs: 40_000 }, '192.0.2.2')).statusCode).toBe(204);
      expect(await store.read(NOW)).toEqual([
        { day: '2026-12-17', kind: 'failure', key: 'ice-failed', bucket: '10-30s', count: 1 },
        { day: '2026-12-17', kind: 'failure', key: 'ice-failed', bucket: 'ge30s', count: 1 },
      ]);
      expect(log).toHaveBeenCalledTimes(2);
      expect(log.mock.calls[0]).toEqual([JSON.stringify({ event: 'connect-failure', ...failure })]);
    } finally { await a.close(); }
  });
  it('keeps the counts when the API restarts on the same database', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const store = memoryConnectOutcomeStore();
    const first = await make(store); await post(first, '/connect-failures', failure); await first.close();
    const second = await make(store);
    try {
      await post(second, '/connect-failures', failure);
      expect(await store.read(NOW)).toEqual([{ day: '2026-12-17', kind: 'failure', key: 'ice-failed', bucket: '10-30s', count: 2 }]);
    } finally { await second.close(); }
  });
  it('counts nothing for a refused report, and nothing for an invalid one', async () => {
    const store = memoryConnectOutcomeStore(), a = await make(store);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      for (let i = 0; i < 2; i++) await post(a, '/connect-failures', failure);
      expect((await post(a, '/connect-failures', failure)).statusCode).toBe(429);
      expect((await post(a, '/connect-failures', { ...failure, room: 'ABCD' }, '192.0.2.9')).statusCode).toBe(400);
      expect(await store.read(NOW)).toEqual([{ day: '2026-12-17', kind: 'failure', key: 'ice-failed', bucket: '10-30s', count: 2 }]);
    } finally { await a.close(); }
  });
  it('answers 204, writes the line and never throws when the store fails', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store: Outcomes = { record: () => Promise.reject(new Error('db down')), read: async () => [] };
    const a = await make(store);
    try {
      expect((await post(a, '/connect-failures', failure)).statusCode).toBe(204);
      expect(log).toHaveBeenCalledTimes(1);
    } finally { await a.close(); }
  });
});

describe('2581 anonymous success report', () => {
  it('counts the path and the time bucket, answers 204, logs nothing and stores nothing else', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const record = vi.fn(async () => {});
    const a = await make({ record, read: async () => [] });
    try {
      const r = await post(a, '/connect-successes', success, '192.0.2.77', { authorization: 'Bearer device-secret', cookie: 'session=account', 'user-agent': 'full identifying UA', origin: 'http://localhost:4175' });
      expect(r.statusCode).toBe(204);
      expect(r.headers['access-control-allow-origin']).toBe('*');
      expect(record).toHaveBeenCalledOnce();
      // Day only: the exact arguments are the server clock, the kind, the path and a bucket id; nothing from the request.
      expect(record.mock.calls[0]).toEqual([NOW, 'success', 'srflx', '1-3s']);
      expect(JSON.stringify(record.mock.calls)).not.toMatch(/192\.0\.2|Bearer|session|identifying|2500/);
      expect(log).not.toHaveBeenCalled();
    } finally { await a.close(); }
  });
  it.each(CONNECT_SUCCESS_PATHS)('counts path %s', async path => {
    const store = memoryConnectOutcomeStore(), a = await make(store);
    try {
      expect((await post(a, '/connect-successes', { path, elapsedMs: 0 })).statusCode).toBe(204);
      expect(await store.read(NOW)).toEqual([{ day: '2026-12-17', kind: 'success', key: path, bucket: 'lt1s', count: 1 }]);
    } finally { await a.close(); }
  });
  it.each([[0, 'lt1s'], [999, 'lt1s'], [1000, '1-3s'], [2999, '1-3s'], [3000, '3-10s'], [9999, '3-10s'], [10_000, '10-30s'], [29_999, '10-30s'], [30_000, 'ge30s'], [86_400_000, 'ge30s']] as const)(
    'puts %i ms into bucket %s', (ms, bucket) => { expect(connectTimeBucket(ms)).toBe(bucket); });
  it('refuses a report with extra fields, a wrong value or the wrong shape, and stores nothing', async () => {
    const store = memoryConnectOutcomeStore(), a = await make(store);
    try {
      const invalid: unknown[] = [null, [], {}, 'srflx', { path: 'srflx' }, { elapsedMs: 5 },
        { ...success, role: 'host' }, { ...success, room: 'ABCD' }, { ...success, device: 'private-device' }, { ...success, build: '012345abcdef' },
        { ...success, browser: 'firefox' }, { ...success, ice: [] }, { ...success, account: 'a1' }, { ...success, ua: 'full user agent' },
        { path: 'unknown', elapsedMs: 5 }, { path: 'mdns', elapsedMs: 5 }, { path: '192.0.2.1', elapsedMs: 5 }, { path: ['host'], elapsedMs: 5 },
        { ...success, elapsedMs: '2500' }, { ...success, elapsedMs: -1 }, { ...success, elapsedMs: 1.5 }, { ...success, elapsedMs: 86_400_001 }, { ...success, elapsedMs: null }];
      let client = 0;
      for (const payload of invalid) {
        const r = await post(a, '/connect-successes', payload, `198.51.100.${++client}`);
        expect(r.statusCode, JSON.stringify(payload)).toBe(400);
      }
      expect((await post(a, '/connect-successes', { ...success, pad: 'x'.repeat(200) }, '203.0.113.1')).statusCode).toBe(413);
      expect(await store.read(NOW)).toEqual([]);
    } finally { await a.close(); }
  });
  it('accepts at most 128 bytes', async () => {
    const a = await make();
    try {
      const body = JSON.stringify(success);
      const send = (payload: string, ip: string) => a.inject({ method: 'POST', url: '/connect-successes', payload, remoteAddress: ip, headers: { 'content-type': 'application/json' } });
      expect((await send(body.padEnd(128, ' '), '192.0.2.1')).statusCode).toBe(204);
      expect((await send(body.padEnd(129, ' '), '192.0.2.2')).statusCode).toBe(413);
    } finally { await a.close(); }
  });
  it('answers the cross-origin preflight for any origin without credentials', async () => {
    const a = await make();
    try {
      const pre = await a.inject({ method: 'OPTIONS', url: '/connect-successes', headers: { origin: 'http://localhost:4175', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
      expect(pre.statusCode).toBe(204);
      expect(pre.headers['access-control-allow-origin']).toBe('*');
      expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
    } finally { await a.close(); }
  });
  it('never reads the device or session of the request', async () => {
    const { memoryStore } = await import('../src/memory-store');
    const store = memoryStore(), lookup = vi.spyOn(store, 'deviceBySecretHash');
    const a = await make(undefined, { store });
    try {
      await post(a, '/connect-successes', success, '192.0.2.1', { authorization: 'Bearer device-secret', cookie: 'session=account' });
      expect(lookup).not.toHaveBeenCalled();
    } finally { await a.close(); }
  });
  it('answers 204 when the store fails and 204 within the wait when it hangs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = await make({ record: () => Promise.reject(new Error('db down')), read: async () => [] });
    const hanging = await make({ record: () => new Promise(() => {}), read: async () => [] }, { connectOutcomes: { store: { record: () => new Promise(() => {}), read: async () => [] }, waitMs: 20 } });
    try {
      expect((await post(failing, '/connect-successes', success)).statusCode).toBe(204);
      expect((await post(hanging, '/connect-successes', success)).statusCode).toBe(204);
    } finally { await failing.close(); await hanging.close(); }
  });
});

describe('2581 success budget', () => {
  it('lets one client report 4 links a minute and refuses the 5th without touching the failure budget', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await make();
    try {
      for (let i = 0; i < 4; i++) expect((await post(a, '/connect-successes', success)).statusCode).toBe(204);
      const refused = await post(a, '/connect-successes', success);
      expect(refused.statusCode).toBe(429);
      expect(refused.headers['retry-after']).toBeDefined();
      expect((await post(a, '/connect-failures', failure)).statusCode).toBe(204); // the failure routes keep their own budgets
    } finally { await a.close(); }
  });
  it('bounds a flood from many addresses at 30 a minute and spends no global budget on refused repeats', async () => {
    const store = memoryConnectOutcomeStore(), a = await make(store);
    try {
      for (let i = 0; i < 20; i++) await post(a, '/connect-successes', success, '2001:db8:1:2::1'); // one /64: 4 pass, 16 refused
      for (let i = 0; i < 26; i++) expect((await post(a, '/connect-successes', success, `192.0.2.${i + 1}`)).statusCode, `client ${i}`).toBe(204);
      expect((await post(a, '/connect-successes', success, '192.0.2.200')).statusCode).toBe(429);
      expect((await store.read(NOW)).reduce((n, r) => n + r.count, 0)).toBe(30);
    } finally { await a.close(); }
  });
  it('does not take successes from the failure budget', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const a = await make();
    try {
      for (let i = 0; i < 30; i++) await post(a, '/connect-successes', success, `192.0.2.${i + 1}`);
      for (let i = 0; i < 10; i++) expect((await post(a, '/connect-failures', failure, `198.51.100.${i + 1}`)).statusCode).toBe(204);
    } finally { await a.close(); }
  });
});

describe('2581 old and new on both sides', () => {
  it('a released client that sends only the old failure report is counted like a new one', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const store = memoryConnectOutcomeStore(), a = await make(store);
    try {
      const { iceServers: _omitted, ...legacy } = { ...failure, iceServers: undefined };
      expect((await post(a, '/connect-failures', legacy)).statusCode).toBe(204);
      expect((await store.read(NOW)).map(r => r.key)).toEqual(['ice-failed']);
    } finally { await a.close(); }
  });
  it('the server needs no success report: matches and failures work with none ever sent', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const store = memoryConnectOutcomeStore(), a = await make(store);
    try {
      expect((await post(a, '/connect-failures', failure)).statusCode).toBe(204);
      expect((await store.read(NOW)).filter(r => r.kind === 'success')).toEqual([]);
    } finally { await a.close(); }
  });
});
