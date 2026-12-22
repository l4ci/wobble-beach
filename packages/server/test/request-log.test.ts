import { memoryWorld } from '../src/memory-world';
import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testApp } from './test-app';
import { loadAuthPolicy } from '../src/auth-config';
import { createAccountRequests } from '../../../src/app/account-request';

// #1655 slice 2: the request log tells sessions and client builds apart, and still holds no id, token, address or IP.
const origin = 'https://wobble-beach.gg';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const IP = '203.0.113.9';
const BUILD = '0123456789ab';

async function fixture() {
  const lines: string[] = [];
  const mails: { email: string; token: string }[] = [];
  const { store, auth } = memoryWorld();
  const app = await testApp({
    store, newSecret: () => randomBytes(32).toString('base64url'), requestLog: l => lines.push(l),
    auth: { store: auth, policy: loadAuthPolicy({ AUTH_SESSION_READS_PER_SESSION: '60' }), mailer: { async sendSignOutCode(){},async sendLogin(email, link) { mails.push({ email, token: decodeURIComponent(link.split('=')[1]!.split('&')[0]!) }); } } },
  });
  const login = async (email: string) => {
    const r = await app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email }, remoteAddress: IP });
    const requested = String(r.headers['set-cookie']).split(';')[0]!;
    const c = await app.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: requested }, payload: { token: mails.at(-1)!.token }, remoteAddress: IP });
    const cookie = String(c.headers['set-cookie']).split(';')[0]!;
    return { cookie, secret: cookie.split('=').slice(1).join('='), token: mails.at(-1)!.token, csrf: c.json<{ csrfToken: string }>().csrfToken };
  };
  const get = (cookie?: string, headers: Record<string, string | string[]> = {}) =>
    app.inject({ url: '/account', headers: { ...(cookie ? { cookie } : {}), ...headers }, remoteAddress: IP });
  const last = () => JSON.parse(lines.at(-1)!) as Record<string, unknown>;
  return { app, lines, login, get, last };
}

describe('request log: session hash and client build (#1655)', () => {
  it('logs a short keyed session hash, the same for one session and different between sessions', async () => {
    const f = await fixture();
    const a = await f.login('a@example.com'), b = await f.login('b@example.com');
    await f.get(a.cookie); const first = f.last().session;
    await f.get(a.cookie); const again = f.last().session;
    await f.get(b.cookie); const other = f.last().session;
    expect(first).toMatch(/^[0-9a-f]{10}$/);
    expect(again).toBe(first);
    expect(other).toMatch(/^[0-9a-f]{10}$/);
    expect(other).not.toBe(first);
    // Keyed: neither the store's unkeyed session hash nor a prefix of it.
    expect(hash(a.secret).startsWith(first as string)).toBe(false);
    await f.app.close();
  });

  it('logs the session hash on a request the per-session budget refuses, the same as on its admitted requests', async () => {
    const f = await fixture();
    const a = await f.login('a@example.com');
    const seen = new Map<number, Set<unknown>>();
    for (let i = 0; i < 62; i++) { const r = await f.get(a.cookie); const s = seen.get(r.statusCode) ?? new Set(); s.add(f.last().session); seen.set(r.statusCode, s); }
    expect([...seen.keys()].sort()).toEqual([200, 429]);
    const [admitted] = [...seen.get(200)!];
    expect(seen.get(200)!.size).toBe(1);
    expect([...seen.get(429)!]).toEqual([admitted]);
    expect(admitted).toMatch(/^[0-9a-f]{10}$/);
    await f.app.close();
  });

  it('logs no session hash for a request without a live session', async () => {
    const f = await fixture();
    await f.get(); expect(f.last()).not.toHaveProperty('session');
    await f.get('wobble_session=made-up'); expect(f.last()).not.toHaveProperty('session');
    expect(f.last().status).toBe(401);
    await f.app.close();
  });

  it('logs a well-formed client build and nothing for a missing, malformed or repeated header, without failing the request', async () => {
    const f = await fixture();
    const a = await f.login('a@example.com');
    expect((await f.get(a.cookie, { 'x-wobble-build': BUILD })).statusCode).toBe(200);
    expect(f.last().build).toBe(BUILD);
    for (const bad of ['', 'ABCDEF012345', '0123456789abc', '0123456789a', '0123456789a\n{"event":"x"}', '"x"', 'x'.repeat(5000)]) {
      const r = await f.get(a.cookie, { 'x-wobble-build': bad });
      expect(r.statusCode).toBe(200);
      expect(f.last()).not.toHaveProperty('build');
    }
    expect((await f.get(a.cookie, { 'x-wobble-build': [BUILD, BUILD] })).statusCode).toBe(200);
    expect(f.last()).not.toHaveProperty('build');
    await f.get(a.cookie); expect(f.last()).not.toHaveProperty('build');
    await f.app.close();
  });

  it('logs the build the client adapter sends (header name and format agree end to end)', async () => {
    const f = await fixture();
    const a = await f.login('a@example.com');
    const fetch = (async (url: string, init: RequestInit) => {
      const r = await f.app.inject({ method: init.method as 'GET', url: url.replace(origin, ''), headers: { ...(init.headers as Record<string, string>), cookie: a.cookie }, remoteAddress: IP });
      return new Response(r.body || null, { status: r.statusCode });
    }) as unknown as typeof globalThis.fetch;
    const api = createAccountRequests({ origin, fetch, build: BUILD, identity: () => ({ csrfToken: a.csrf }), deviceToken: () => null });
    expect(await api.send({ method: 'GET', path: '/account' }, { auth: { session: 'required', device: 'none' } })).toMatchObject({ kind: 'ok', status: 200 });
    expect(f.last()).toMatchObject({ route: '/account', status: 200, build: BUILD });
    expect(f.last().session).toMatch(/^[0-9a-f]{10}$/);
    await f.app.close();
  });

  it('never holds the raw session id, a token, an e-mail address or an IP address', async () => {
    const f = await fixture();
    const a = await f.login('Player@Example.com');
    await f.get(a.cookie, { 'x-wobble-build': BUILD });
    await f.app.inject({ method: 'POST', url: '/account/heartbeat', headers: { origin, cookie: a.cookie, 'x-csrf-token': a.csrf, 'x-wobble-build': BUILD }, remoteAddress: IP });
    const log = f.lines.join('\n');
    expect(f.lines.some(l => 'session' in JSON.parse(l))).toBe(true);
    for (const secret of [a.secret, encodeURIComponent(a.secret), hash(a.secret), a.token, a.csrf, hash(a.csrf), 'player@example.com', 'Player@Example.com', IP, hash(IP)]) {
      expect(log).not.toContain(secret);
    }
    for (const l of f.lines) {
      expect(Object.keys(JSON.parse(l)).every(k => ['event', 'id', 'method', 'route', 'status', 'ms', 'session', 'build'].includes(k))).toBe(true);
    }
    await f.app.close();
  });
});
