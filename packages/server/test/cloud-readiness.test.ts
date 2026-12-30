import { afterEach, expect, it } from 'vitest';
import net from 'node:net';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import { memoryStore } from '../src/memory-store';
import { FEEDBACK_ROUTES, ROUTES, isCloudPath, routePath } from '@wobble/shared';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

it('223 missing deletion journal keeps cloud and auth closed while the process remains available', async () => {
  const deps: AppDeps & { cloudReady(): boolean } = {
    store: memoryStore(), hashSecret: secret => secret, newSecret: () => 'test-w2', cloudReady: () => false,
  };
  const app = await testApp(deps); apps.push(app);
  expect((await app.inject({ method: 'POST', url: '/devices' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/v3/sync' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/account' })).statusCode).toBe(503);
  expect((await app.inject({ method: 'GET', url: '/nope' })).statusCode).toBe(404);
});

// Percent-encode every ASCII letter, so the raw URL no longer matches the table.
const encodeLetters = (path: string): string => path.replace(/[a-z]/gi, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
const encodeOne = (path: string): string => path.replace(/[a-z]/i, c => '%' + c.charCodeAt(0).toString(16));

it('705 percent-encoded spellings of every cloud route stay closed while the cloud is not ready', async () => {
  const app = await testApp({ hashSecret: secret => secret, newSecret: () => 'test-705', cloudReady: () => false }); apps.push(app);
  const routes = Object.values({ ...ROUTES, ...FEEDBACK_ROUTES }).filter(r => r.path !== ROUTES.connectFailure.path && r.path !== ROUTES.connectSuccess.path && r.path !== ROUTES.visit.path && r.path !== ROUTES.replayShared.path && r.path !== ROUTES.watchMatches.path && r.path !== ROUTES.tournamentPass.path && r.path !== ROUTES.tournamentRooms.path && r.path !== ROUTES.playtest.path && r.path !== ROUTES.playtestVote.path && r.path !== FEEDBACK_ROUTES.feedback.path); // visit, shared-replay reads and the matches in memory are not cloud paths
  for (const { method, path } of routes) {
    const concrete = routePath(path, { id: 'abc', shareId: 'abc', code: 'ABCD2345' });
    for (const url of [concrete, encodeOne(concrete), encodeLetters(concrete)]) {
      const res = await app.inject({ method, url });
      expect(res.statusCode, `${method} ${url}`).toBe(503);
    }
  }
});

it('1516 the current (/v4) and the previous (/v3) save prefixes both fail closed while the cloud is not ready', async () => {
  const paths = ['/v3/sync', '/v4/sync', '/v3/account/saves', '/v4/account/saves', '/v3/account/saves/poll', '/v4/account/saves/poll', '/v3/account/saves/select', '/v4/account/saves/select'];
  for (const path of paths) expect(isCloudPath(path), path).toBe(true);
  const app = await testApp({ hashSecret: secret => secret, newSecret: () => 'test-1516', cloudReady: () => false }); apps.push(app);
  for (const url of paths) expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(503);
  expect(ROUTES.syncPush.path).toBe('/v4/sync');
  expect(ROUTES.accountSavesWrite.path).toBe('/v4/account/saves');
});

it('705 percent-encoded legacy save paths still answer 426', async () => {
  const app = await testApp({ hashSecret: secret => secret, newSecret: () => 'test-705' }); apps.push(app);
  for (const url of ['/sync', '/v2/sync', '/account/saves', '/account/saves/x', '/v2/account/saves', '/v2/account/saves/x']) {
    for (const spelled of [url, encodeOne(url), encodeLetters(url)]) {
      expect((await app.inject({ method: 'GET', url: spelled })).statusCode, spelled).toBe(426);
    }
  }
});

it('705 double encoding, %2F and malformed escapes never reach a handler while the cloud is not ready', async () => {
  const app = await testApp({ hashSecret: secret => secret, newSecret: () => 'test-705', cloudReady: () => false }); apps.push(app);
  for (const url of ['/v3/%2573ync', '/v3%2Fsync', '/account%2Fsaves', '/v3/sync%zz', '/v3/%zzsync', '/account/%zz']) {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode, url).not.toBe(200);
  }
});

// app.inject strips '#' and rewrites absolute targets, so only a real socket shows what the router matches.
const rawStatus = (port: number, line: string): Promise<number> => new Promise((resolve, reject) => {
  const sock = net.connect(port, '127.0.0.1');
  let data = '';
  sock.on('connect', () => sock.write(`${line} HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`));
  sock.on('data', chunk => { data += chunk; });
  sock.on('end', () => resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(data)?.[1])));
  sock.on('error', reject);
});

it('705 fragments and absolute-form targets stay closed on a real socket while the cloud is not ready', async () => {
  const app = await testApp({ hashSecret: secret => secret, newSecret: () => 'test-705', cloudReady: () => false }); apps.push(app);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as net.AddressInfo).port;
  for (const line of ['GET /v3/sync#x', 'POST /devices#', 'GET /account#a', 'POST /replays/share#', 'GET /admin/stats#',
    'GET /v3/account/saves#', 'GET /v3/%73ync#%zz', 'GET http://x/v3/sync']) {
    expect(await rawStatus(port, line), line).toBe(503);
  }
});
