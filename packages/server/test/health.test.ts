import { afterEach, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import { DEFAULT_LIMITS } from '../src/config';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const make = async (extra: Partial<AppDeps> = {}) => {
  const app = await testApp({ hashSecret: s => s, newSecret: () => 'x', ...extra }); apps.push(app); return app;
};

it('773 healthz answers 200 when the database answers and reports cloud readiness', async () => {
  const app = await make({ ping: async () => {}, cloudReady: () => true });
  const res = await app.inject({ method: 'GET', url: '/healthz' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok', database: true, cloud: true });
});

it('773 healthz stays 200 but says cloud:false while the cloud is locked', async () => {
  const app = await make({ ping: async () => {}, cloudReady: () => false });
  const res = await app.inject({ method: 'GET', url: '/healthz' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok', database: true, cloud: false });
});

it('782 healthz reports the release version when the app is given one, on 200 and 503', async () => {
  const ok = await make({ ping: async () => {}, version: '0.11.0' });
  expect((await ok.inject({ method: 'GET', url: '/healthz' })).json()).toEqual({ status: 'ok', database: true, cloud: true, version: '0.11.0' });
  const down = await make({ ping: async () => { throw new Error('x'); }, version: '0.11.0' });
  expect((await down.inject({ method: 'GET', url: '/healthz' })).json()).toMatchObject({ status: 'unavailable', version: '0.11.0' });
});

it('773 healthz answers 503 when the database fails, without the error text', async () => {
  const app = await make({ ping: async () => { throw new Error('secret-host:5432 refused'); } });
  const res = await app.inject({ method: 'GET', url: '/healthz' });
  expect(res.statusCode).toBe(503);
  expect(res.body).not.toContain('secret-host');
  expect(res.json()).toMatchObject({ status: 'unavailable', database: false });
});

it('773 healthz is not rate limited', async () => {
  const app = await make({ ping: async () => {}, limits: { ...DEFAULT_LIMITS, requestsPerMinute: 2 } });
  for (let i = 0; i < 6; i++) expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
});

it('773 request log has id, route pattern, status and latency but no URL, query, headers or address', async () => {
  const lines: string[] = [];
  const app = await make({ requestLog: l => lines.push(l), ping: async () => {} });
  await app.inject({ method: 'GET', url: '/nope?token=abc', headers: { authorization: 'Bearer s3cret', cookie: 'sid=zzz' }, remoteAddress: '203.0.113.9' });
  await app.inject({ method: 'GET', url: '/healthz' });
  expect(lines).toHaveLength(1); // healthz probes are not logged
  const entry = JSON.parse(lines[0]!);
  expect(Object.keys(entry).sort()).toEqual(['event', 'id', 'method', 'ms', 'route', 'status']);
  expect(entry).toMatchObject({ event: 'request', method: 'GET', route: 'unmatched', status: 404 });
  expect(typeof entry.id).toBe('string');
  expect(typeof entry.ms).toBe('number');
  for (const secret of ['abc', 's3cret', 'zzz', '203.0.113.9', 'token']) expect(lines[0]).not.toContain(secret);
});

const healthOf = async (app: Awaited<ReturnType<typeof make>>) => (await app.inject({ method: 'GET', url: '/healthz' })).json<Record<string, unknown>>();

it('3155 a database that takes no writes shows as dbWrite:false with status 200, and recovers', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  let refused = true;
  const app = await make({ ping: async () => {}, writeProbeMs: 5, probeWrite: async () => { if (refused) throw Object.assign(new Error('value player@example.com'), { code: '25006' }); } });
  await app.ready();
  await vi.waitFor(async () => expect(await healthOf(app)).toEqual({ status: 'ok', database: true, cloud: true, dbWrite: false }));
  expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  expect(log).toHaveBeenCalledWith('database write check failed: Error [25006]');
  refused = false;
  await vi.waitFor(async () => expect(await healthOf(app)).not.toHaveProperty('dbWrite'));
  log.mockRestore();
});

it('3155 a write check that never answers counts as failed', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = await make({ ping: async () => {}, writeProbeMs: 5, probeWrite: () => new Promise<void>(() => {}) });
  await app.ready();
  await vi.waitFor(async () => expect(await healthOf(app)).toMatchObject({ dbWrite: false }));
  log.mockRestore();
});

it('3155 the write check runs at start and on its timer, never for a request', async () => {
  const probeWrite = vi.fn(async () => {});
  const app = await make({ ping: async () => {}, probeWrite });
  await app.ready();
  for (let i = 0; i < 3; i++) await healthOf(app);
  expect(probeWrite).toHaveBeenCalledTimes(1);
});
