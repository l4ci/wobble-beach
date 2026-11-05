import { afterEach, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

it('223 missing deletion journal keeps cloud and auth closed while the process remains available', async () => {
  const deps: AppDeps & { cloudReady(): boolean } = {
    store: memoryStore(), hashSecret: secret => secret, newSecret: () => 'test-w2', cloudReady: () => false,
  };
  const app = await buildApp(deps); apps.push(app);
  expect((await app.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/v2/sync' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/account' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/nope' })).statusCode).toBe(404);
});
