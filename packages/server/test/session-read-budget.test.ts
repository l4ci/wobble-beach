import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { memoryWorld } from '../src/memory-world';
import { loadAuthPolicy } from '../src/auth-config';
import { testApp, testHash } from './test-app';

const origin = 'https://wobble-beach.gg';
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
async function fixture(env: Record<string, string> = {}) {
  let now = 1000;
  const { store, auth } = memoryWorld(() => now);
  const app = await testApp({ store, now: () => now, matches: { enabled: true, sweepMs: 0 }, auth: { store: auth, policy: loadAuthPolicy(env) } });
  apps.push(app);
  app.get('/unclassified-read', async (req, reply) => { await app.accountGuard.requireSession(req); return reply.code(204).send(); });
  const session = async (name: string) => {
    await auth.issue({ hash: name, email: `${name}@example.test`, accountId: null, expiresAt: now + 10000, requestHash: 'binding' }, now);
    await auth.redeem(name, { hash: testHash(name), csrfHash: testHash('csrf'), now, idleMs: 600000, absoluteMs: 600000, requestHash: 'binding' });
    return { cookie: `wobble_session=${name}`, origin, 'x-csrf-token': 'csrf' };
  };
  return { app, session, advance: (ms: number) => { now += ms; } };
}

// Concrete HTTP routes, including aliases and HEAD: a family name or GET method alone is insufficient to classify a read.
const reads: ['GET' | 'HEAD' | 'POST', string][] = [
  ['GET', '/account'], ['HEAD', '/account'], ['GET', '/v4/account/saves'], ['GET', '/v3/account/saves'],
  ['GET', '/v4/account/saves/poll'], ['GET', '/v3/account/saves/poll'], ['GET', '/account/economy/profile'],
  ['GET', '/account/achievements/profile'], ['GET', '/account/friends'], ['GET', '/account/board-entry'],
  ['GET', '/account/rating'], ['GET', '/leaderboard'], ['GET', '/profiles/aaaaaaaaaaaaaaaaaaaaaa'],
  ['GET', '/v4/account/referrals'], ['GET', '/account/replays'], ['GET', '/account/replays/replayid'],
  ['POST', '/account/heartbeat'], ['POST', '/account/matches/tickets/aaaaaaaaaaaaaaaaaaaaaa/public-id'],
];
describe('2529 session read budgets', () => {
  it.each(reads)('%s %s uses the bounded read bucket even when changes are exhausted', async (method, url) => {
    const f = await fixture({ AUTH_SESSION_PER_SESSION: '1', AUTH_SESSION_READS_PER_SESSION: '1' });
    const headers = await f.session('player');
    expect((await f.app.inject({ method: 'POST', url: '/account/logout', headers: { ...headers, 'x-csrf-token': '' } })).statusCode).toBe(403);
    // Some handlers require a linked device/body too; a refusal there still spends exactly one read.
    expect((await f.app.inject({ method, url, headers })).statusCode).not.toBe(429);
    const hit = await f.app.inject({ method, url, headers });
    expect([hit.statusCode, hit.headers['retry-after']]).toEqual([429, '60']);
  });

  it.each(['/account/matches/tickets/aaaaaaaaaaaaaaaaaaaaaa', '/admin/accounts', '/admin/connections', '/admin/stats', '/unclassified-read'])('%s keeps the strict cap', async url => {
    const f = await fixture({ AUTH_SESSION_PER_SESSION: '1' });
    const headers = await f.session('player');
    await f.app.inject({ method: 'POST', url: '/account/logout', headers: { ...headers, 'x-csrf-token': '' } });
    expect((await f.app.inject({ url, headers })).statusCode).toBe(429);
    expect((await f.app.inject({ url: '/account', headers })).statusCode).toBe(200);
  });

  it('limits a stolen cookie across IPs to 360 reads, shares HEAD/heartbeat, and resets only after 60 seconds', async () => {
    const f = await fixture(), headers = await f.session('player');
    for (let i = 0; i < 360; i++) expect((await f.app.inject({ url: '/account', headers, remoteAddress: i % 2 ? '192.0.2.1' : '192.0.2.2' })).statusCode).toBe(200);
    const hit = await f.app.inject({ url: '/account', headers });
    expect([hit.statusCode, hit.headers['retry-after'], hit.json()]).toEqual([429, '60', { error: 'rate-limit' }]);
    expect((await f.app.inject({ method: 'HEAD', url: '/account', headers })).statusCode).toBe(429);
    expect((await f.app.inject({ method: 'POST', url: '/account/heartbeat', headers })).statusCode).toBe(429);
    // Read exhaustion cannot block a change, and the change still checks CSRF.
    expect((await f.app.inject({ method: 'POST', url: '/account/logout', headers: { ...headers, 'x-csrf-token': '' } })).statusCode).toBe(403);
    f.advance(59999);
    expect((await f.app.inject({ url: '/account', headers })).statusCode).toBe(429);
    f.advance(1);
    expect((await f.app.inject({ url: '/account', headers })).statusCode).toBe(200);
    console.info('2529 read ceiling: 360 per 60000 ms; first refusal: 361; change ceiling: 60');
  });

  it('fails closed at read capacity without using the capacity for changes', async () => {
    const f = await fixture({ AUTH_BUCKET_CAPACITY: '1' });
    const a = await f.session('first'), b = await f.session('second');
    expect((await f.app.inject({ url: '/account', headers: a })).statusCode).toBe(200);
    expect((await f.app.inject({ url: '/account', headers: b })).statusCode).toBe(429);
    expect((await f.app.inject({ method: 'POST', url: '/account/logout', headers: { ...b, 'x-csrf-token': '' } })).statusCode).toBe(403);
  });
});
