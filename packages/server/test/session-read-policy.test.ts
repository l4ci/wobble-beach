import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance, FastifyServerOptions, HTTPMethods } from 'fastify';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { ROUTES, previousSavePath } from '@wobble/shared';
import { memoryWorld } from '../src/memory-world';
import { loadAuthPolicy } from '../src/auth-config';
import { testApp, testHash } from './test-app';

// Observe the real Fastify route table before buildApp registers its routes. The factory still returns real Fastify;
// no handler, store, admission, or request is replaced. This includes aliases, auto-HEAD and routes outside ROUTES.
const registered = vi.hoisted(() => [] as { method: HTTPMethods; url: string }[]);
vi.mock('fastify', async importOriginal => {
  const real = await importOriginal<typeof import('fastify')>();
  return { ...real, default: (options?: FastifyServerOptions) => {
    const app = real.default(options);
    app.addHook('onRoute', route => {
      for (const method of Array.isArray(route.method) ? route.method : [route.method]) registered.push({ method, url: route.url });
    });
    return app;
  } };
});
const expectedPassive = [
  'GET /account',
  'GET /account/achievements/:profileId',
  'GET /account/board-entry',
  'GET /account/economy/:profileId',
  'GET /account/friends',
  'GET /account/rating',
  'GET /account/replays',
  'GET /account/replays/:id',
  'GET /leaderboard',
  'GET /profiles/:publicId',
  'GET /v3/account/saves',
  'GET /v3/account/saves/poll',
  'GET /v4/account/referrals',
  'GET /v4/account/saves',
  'GET /v4/account/saves/poll',
  'POST /account/friends/search',
  'POST /account/heartbeat',
  'POST /account/matches/tickets/:id/public-id',
];
// Inspect the private policy without adding a production export just for tests. Evaluate the actual initializer and
// its top-level updates with the real route constants; the expected method/pattern strings above are independent.
function readPassivePolicy(): ReadonlySet<string> {
  const source = ts.createSourceFile('account-guard.ts', readFileSync(new URL('../src/http/account-guard.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const mentionsPolicy = (node: ts.Node): boolean => {
    if (ts.isIdentifier(node) && node.text === 'passiveRoutes') return true;
    return ts.forEachChild(node, child => mentionsPolicy(child) || undefined) === true;
  };
  const statements = source.statements.filter(node => !ts.isFunctionDeclaration(node) && mentionsPolicy(node));
  const code = ts.transpileModule(statements.map(node => node.getText(source)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new Function('ROUTES', 'previousSavePath', `${code}\nreturn passiveRoutes;`)(ROUTES, previousSavePath) as ReadonlySet<string>;
}
const passiveRoutes = readPassivePolicy();
const presenceWrites = ['POST /account/presence/pass', 'PUT /account/presence/settings'];
it('pins the exact passive method + route patterns, so adding a write fails', () => {
  expect([...passiveRoutes].sort()).toEqual(expectedPassive);
  expect(presenceWrites.filter(route => passiveRoutes.has(route))).toEqual([]);
});

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
it('every registered cookie-authenticated route outside the allowlist spends the strict budget', async () => {
  const now = 1000, origin = 'https://wobble-beach.gg';
  const { store, auth } = memoryWorld(() => now);
  registered.length = 0;
  const app = await testApp({ store, now: () => now, matches: { enabled: true, sweepMs: 0 },
    auth: { store: auth, policy: loadAuthPolicy({ AUTH_SESSION_PER_SESSION: '1' }) } });
  apps.push(app);
  await app.ready();
  const sessionCheck = vi.spyOn(app.accountGuard, 'requireSession');
  const priorCheck = vi.spyOn(app.accountGuard, 'chargePriorSession');
  const routes = [...new Map(registered.map(route => [`${route.method} ${route.url}`, route])).values()];
  const checked: string[] = [];
  for (const [index, route] of routes.entries()) {
    const key = `${route.method === 'HEAD' ? 'GET' : route.method} ${route.url}`;
    if (passiveRoutes.has(key)) continue;
    const name = `route${index}`, binding = `${name}-binding`, token = `${name}-rotation`;
    await auth.issue({ hash: name, email: `${name}@example.test`, accountId: null, expiresAt: now + 10000, requestHash: 'first' }, now);
    await auth.redeem(name, { hash: testHash(name), csrfHash: testHash('csrf'), now, idleMs: 600000, absoluteMs: 600000, requestHash: 'first' });
    // Valid replacement credentials reach the late prior-session admission of both login completion routes.
    await auth.issue({ hash: testHash(token), email: `${name}@example.test`, accountId: null, expiresAt: now + 10000,
      requestHash: testHash(binding), codeHash: testHash(`login-code:${binding}:123456`) }, now);
    const headers = { origin, cookie: `wobble_session=${name}; __Secure-wobble_login=${binding}`, 'x-csrf-token': '', 'x-wobble-confirm': '1' };
    expect((await app.inject({ method: 'POST', url: '/account/logout', headers })).statusCode).toBe(403);
    sessionCheck.mockClear(); priorCheck.mockClear();
    const url = route.url.replace(/:[A-Za-z]+/g, 'a'.repeat(22));
    const payload = route.url === '/account/confirm' ? { token } : route.url === '/account/login/code' ? { code: '123456' } : {};
    const response = await app.inject({ method: route.method, url, headers,
      ...(['GET', 'HEAD', 'OPTIONS'].includes(route.method) ? {} : { payload }) });
    // Discover cookie authentication from the real handler/root hook, never a second hand-maintained route list.
    if (sessionCheck.mock.calls.length === 0 && priorCheck.mock.calls.length === 0) continue;
    checked.push(`${route.method} ${route.url}`);
    expect([response.statusCode, response.headers['retry-after']], `${route.method} ${route.url}`).toEqual([429, '60']);
    expect((await app.inject({ url: '/account', headers })).statusCode, 'strict refusal leaves the read allowance intact').toBe(200);
  }
  expect(checked.length).toBeGreaterThan(0);
  expect(checked).toEqual(expect.arrayContaining(presenceWrites));
  console.info('2529 registered strict cookie routes', JSON.stringify(checked));
});
