import { afterEach, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { ROUTES, routePath } from '@wobble/shared';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

it('223 missing deletion journal keeps cloud and auth closed while the process remains available', async () => {
  const deps: AppDeps & { cloudReady(): boolean } = {
    store: memoryStore(), hashSecret: secret => secret, newSecret: () => 'test-w2', cloudReady: () => false,
  };
  const app = await buildApp(deps); apps.push(app);
  expect((await app.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/v3/sync' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/account' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/nope' })).statusCode).toBe(404);
});

// Percent-encode the first letter of every path segment after a slash, so the raw URL no longer matches the table.
const encodeLetters = (path: string): string => path.replace(/[a-z]/gi, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
const encodeOne = (path: string): string => path.replace(/[a-z]/i, c => '%' + c.charCodeAt(0).toString(16));

it('705 percent-encoded spellings of every cloud route stay closed while the cloud is not ready', async () => {
  const app = await buildApp({ store: memoryStore(), hashSecret: secret => secret, newSecret: () => 'test-705', cloudReady: () => false }); apps.push(app);
  const routes = Object.values(ROUTES).filter(r => r.path !== ROUTES.connectFailure.path && r.path !== ROUTES.ice.path && r.path !== ROUTES.replayShared.path); // ice and shared-replay reads are not cloud paths
  for (const { method, path } of routes) {
    const concrete = routePath(path, { id: 'abc', shareId: 'abc' });
    for (const url of [concrete, encodeOne(concrete), encodeLetters(concrete)]) {
      const res = await app.inject({ method, url });
      expect(res.statusCode, `${method} ${url}`).toBe(503);
    }
  }
});

it('705 percent-encoded legacy save paths still answer 426', async () => {
  const app = await buildApp({ store: memoryStore(), hashSecret: secret => secret, newSecret: () => 'test-705' }); apps.push(app);
  for (const url of ['/sync', '/v2/sync', '/account/saves', '/v2/account/saves/x']) {
    for (const spelled of [url, encodeOne(url), encodeLetters(url)]) {
      expect((await app.inject({ method: 'GET', url: spelled })).statusCode, spelled).toBe(426);
    }
  }
});
