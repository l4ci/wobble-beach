import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { AppDeps } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { loadAuthPolicy } from '../src/auth-config';
import { AuthError, authenticate, bearer, deviceLookup } from '../src/http/auth';
import { registerAccountGuard } from '../src/http/account-guard';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const req = (headers: Record<string, string | undefined>) => ({ headers, ip: '1.2.3.4', method: 'GET', routeOptions: { url: '/v3/account/saves' } }) as unknown as FastifyRequest;
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });

describe('bearer', () => {
  it('reads the secret of a Bearer header only', () => {
    expect(bearer(req({ authorization: 'Bearer abc' }))).toBe('abc');
    for (const h of [{}, { authorization: 'Basic abc' }, { authorization: 'Bearer ' }, { authorization: 'bearer abc' }]) expect(bearer(req(h))).toBeNull();
  });
});

// The guard alone, without the accounts route or any other route: authenticate needs nothing else.
describe('authenticate', () => {
  async function fixture() {
    const store = memoryStore(), auth = memoryAuthStore(), now = Date.UTC(2026, 10, 3);
    const deps: AppDeps = { store, hashSecret: hash, newSecret: () => 'unused', auth: { store: auth, policy: loadAuthPolicy({}) } };
    const app = Fastify();
    app.decorate('now', () => now); // buildApp's clock; the guard and authenticate read it
    registerAccountGuard(app, deps);
    apps.push(app);
    const deviceId = await store.createDevice(hash('dev'));
    await auth.issue({ hash: 'tok', email: 'a@b.de', accountId: null, expiresAt: now + 10000,requestHash:'r' }, now);
    const account = (await auth.redeem('tok', { hash: hash('sess'), csrfHash: 'c', now, idleMs: 1000, absoluteMs: 2000, requestHash: 'r' }))!;
    store.accounts.bindSessionCheck?.(auth.isSessionLive!.bind(auth));
    return { app, deps, auth, deviceId, accountId: account.accountId, deviceOf: deviceLookup(deps) };
  }
  const refusal = async (p: Promise<unknown>) => (await p.then(() => null, e => e)) as AuthError;

  it('returns the device and the proof of a valid bearer plus session', async () => {
    const f = await fixture();
    const out = await authenticate(f.app, req({ authorization: 'Bearer dev', cookie: 'wobble_session=sess' }), f.deps, f.deviceOf);
    expect(out.device).toBe(f.deviceId);
    expect(out.proof).toMatchObject({ accountId: f.accountId, sessionHash: hash('sess') });
  });
  it('refuses a missing or unknown session with 401', async () => {
    const f = await fixture();
    for (const cookie of [{}, { cookie: 'wobble_session=nope' }]) {
      const e = await refusal(authenticate(f.app, req({ authorization: 'Bearer dev', ...cookie }), f.deps, f.deviceOf));
      expect(e).toBeInstanceOf(AuthError);
      expect([e.status, e.code]).toEqual([401, 'unauthorized']);
    }
  });
  it('refuses duplicate wobble_session cookies with 401, whatever their order', async () => {
    const f = await fixture();
    for (const cookie of ['wobble_session=sess; wobble_session=evil', 'wobble_session=evil; wobble_session=sess', 'a=b; wobble_session=sess; wobble_session=sess']) {
      const e = await refusal(authenticate(f.app, req({ authorization: 'Bearer dev', cookie }), f.deps, f.deviceOf));
      expect([e.status, e.code]).toEqual([401, 'unauthorized']);
    }
    const ok = await authenticate(f.app, req({ authorization: 'Bearer dev', cookie: 'other=1; wobble_session=sess' }), f.deps, f.deviceOf);
    expect(ok.device).toBe(f.deviceId);
  });
  it('refuses an unknown device with 401 even under a live session', async () => {
    const f = await fixture();
    const e = await refusal(authenticate(f.app, req({ authorization: 'Bearer other', cookie: 'wobble_session=sess' }), f.deps, f.deviceOf));
    expect([e.status, e.code]).toEqual([401, 'unauthorized']);
  });
  it('refuses a session revoked after the request guard cached it', async () => {
    const f = await fixture(), request = req({ authorization: 'Bearer dev', cookie: 'wobble_session=sess' });
    await f.app.accountGuard.requireSession(request);
    await f.auth.revoke(hash('sess'));
    const e = await refusal(authenticate(f.app, request, f.deps, f.deviceOf));
    expect(e).toBeInstanceOf(AuthError);
    expect([e.status, e.code]).toEqual([401, 'unauthorized']);
  });
});
