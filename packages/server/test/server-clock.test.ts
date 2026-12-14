import { memoryWorld } from '../src/memory-world';
import { createHash } from 'node:crypto';
import type { ServerMsg } from '@wobble/shared';
import type { FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import { testApp } from './test-app';
import { memoryStore } from '../src/memory-store';
import { loadAuthPolicy } from '../src/auth-config';
import { memoryVisitStore, type MemoryVisitStore } from '../src/visit-store';
import { authenticate, deviceLookup } from '../src/http/auth';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
// Far from the real time, so a route that reads Date.now instead of the injected clock is visible.
const T0 = Date.UTC(2040, 0, 1), SKEW_MS = 5 * 60_000, IDLE_MS = 1000;

describe('1506 one injected server clock', () => {
  it('reaches session proofs, sync, admin, signalling and visits', async () => {
    let time = T0;
    const { store, auth } = memoryWorld(), visits = memoryVisitStore();
    const deps: AppDeps = { store, hashSecret: hash, newSecret: () => 'unused', now: () => time,
      auth: { store: auth, policy: loadAuthPolicy({ AUTH_SESSION_PER_IP: '100', AUTH_SESSION_PER_SESSION: '100' }) },
      signal: { idleMs: IDLE_MS }, visits: { store: visits, flushEveryMs: 60_000, rollUpEveryMs: 1_000_000_000, waitMs: 50 } };
    const app = await testApp(deps);
    try {
      // An admin session, minted at the injected time.
      const redeem = async (accountId: string | null) => {
        await auth.issue({ hash: 'tok', email: 'admin@example.com', accountId, expiresAt: time + 10_000, requestHash: 'r' }, time);
        return (await auth.redeem('tok', { hash: hash('sess'), csrfHash: 'c', now: time, idleMs: 60_000, absoluteMs: 120_000, requestHash: 'r' }))!;
      };
      const account = await redeem(null);
      await auth.setRole(account.accountId, true); // revokes the session: sign in again as admin
      await redeem(account.accountId);
      const cookie = 'wobble_session=sess';
      await store.createDevice(hash('dev'));
      const bearer = { authorization: 'Bearer dev' };

      // Session proof.
      const req = { headers: { ...bearer, cookie }, ip: '1.2.3.4', method: 'GET', routeOptions: { url: '/v3/account/saves' } } as unknown as FastifyRequest;
      await expect(authenticate(app, req, deps, deviceLookup(deps)).then(({ proof }) => proof.now())).resolves.toBe(T0);

      // Sync clamps a future save to the injected time plus the skew.
      const push = await app.inject({ method: 'POST', url: '/v3/sync', headers: bearer, payload: { docs: [{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: T0 + 3_600_000 }] } });
      expect(push.statusCode).toBe(200);
      const pulled = (await app.inject({ method: 'GET', url: '/v3/sync?since=0', headers: bearer })).json<{ docs: { updatedAt: number }[] }>().docs;
      expect(pulled[0]!.updatedAt).toBe(T0 + SKEW_MS);

      // Admin reads the injected time.
      const stats = await app.inject({ url: '/admin/stats', headers: { cookie } });
      expect(stats.statusCode).toBe(200);
      expect(stats.json<{ asOf: string }>().asOf).toBe(new Date(T0).toISOString());

      // Signalling: a lone room expires when the injected clock passes its idle lifetime.
      const ws: WebSocket = await app.injectWS('/signal');
      const code = await new Promise<string>(resolve => {
        ws.on('message', raw => { const m = JSON.parse(String(raw)) as ServerMsg; if (m.t === 'room') resolve(m.code); });
        ws.send(JSON.stringify({ t: 'create', name: 'Host', lang: 'en' }));
      });
      const title = async () => /<meta property="og:title" content="([^"]*)"/.exec((await app.inject({ url: `/preview?room=${code}` })).body)?.[1];
      expect(await title()).toContain('Host');
      time = T0 + 5 * IDLE_MS;
      expect(await title()).not.toContain('Host');
      ws.terminate();

      // Visits record the injected time.
      expect((await app.inject({ method: 'POST', url: '/visit', payload: { visit: '11111111-1111-4111-8111-111111111111', first: { path: '/' } } })).statusCode).toBe(204);
    } finally {
      await app.close();
    }
    expect((visits as MemoryVisitStore).dump().visits[0]).toMatchObject({ startedAt: T0 + 5 * IDLE_MS });
  });
  it('#1672 the match sweep reads AppDeps.now, also without auth deps', async () => {
    const store = memoryStore(), swept: number[] = [];
    store.matches.settleDue = async (at: number) => { swept.push(at); return 0; };
    const app = await testApp({ store, newSecret: () => 'unused', now: () => T0, matches: { enabled: true, sweepMs: 5 } });
    try {
      await new Promise(resolve => { setTimeout(resolve, 40); });
    } finally {
      await app.close();
    }
    expect(swept.length).toBeGreaterThan(0);
    expect(new Set(swept)).toEqual(new Set([T0]));
  });
  it('refuses a clock under auth: it would be dropped for the app clock', async () => {
    const { store, auth } = memoryWorld();
    const deps: AppDeps = { store, hashSecret: hash, newSecret: () => 'unused', auth: { store: auth, policy: loadAuthPolicy({}), now: (() => T0) as never } };
    const outcome = await buildApp(deps).then(async app => { await app.close(); return 'built'; }, (e: Error) => e.message);
    expect(outcome).toMatch(/AppDeps\.now/);
  });
});
