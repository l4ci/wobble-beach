import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES, isCloudPath, routePath, type SyncDoc } from '@wobble/shared';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import { createAccountService } from '../../../src/app/account-service';
import { createAdminService } from '../../../src/app/admin-service';
import { createTokenSource, fetchTransport } from '../../../src/app/cloud-transport';
import { fetchIceServers } from '../../../src/app/ice-config';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { buildApp, type AppDeps } from '../src/app';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal } from '../src/deletion-journal';

type Backend = { store: NonNullable<AppDeps['store']>; authStore: NonNullable<AppDeps['auth']>['store'] };

/** The client services against the real app on top of one store pair. `backend` returns a clean pair per call. */
export function protocolRoundtrip(backend: () => Promise<Backend>): void {
  const apps: FastifyInstance[] = [];
  const dirs: string[] = [];
  afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); await Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true }))); });
  async function server(): Promise<FastifyInstance> {
    let n = 0;
    const app = await buildApp({ store: (await backend()).store, hashSecret: s => createHash('sha256').update(s).digest('hex'), newSecret: () => `secret-${++n}` });
    apps.push(app);
    return app;
  }
  /** The client's fetch, answered in-process by the real app. Like a browser it keeps the session cookie and sends the page origin. */
  const via = (app: FastifyInstance) => {
    let cookie = '';
    return (async (url: string, init: RequestInit = {}) => {
      const headers = { origin: 'https://wobble-beach.gg', ...(cookie ? { cookie } : {}), ...init.headers as Record<string, string> };
      const res = await app.inject({ method: init.method as HTTPMethods ?? 'GET', url, headers, payload: init.body as string });
      const set = res.headers['set-cookie'];
      if (set) cookie = String(set).split(';')[0]!;
      return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
  };
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');
  /** A server with accounts: mails land in `links`, deletion runs against a throwaway journal. */
  async function accountServer() {
    const dir = await mkdtemp(join(tmpdir(), 'wobble-roundtrip-')); dirs.push(dir);
    const journalPath = join(dir, 'journal'); await initializeDeletionJournal(journalPath);
    const links: string[] = [], { store, authStore } = await backend();
    const policy = loadAuthPolicy({ AUTH_REQUESTS_PER_ADDRESS: '50', AUTH_REQUESTS_PER_IP: '100', AUTH_CONFIRM_PER_IP: '100', AUTH_SESSION_PER_SESSION: '1000', AUTH_SESSION_PER_IP: '1000' });
    const app = await buildApp({ store, hashSecret: hash, newSecret: () => randomBytes(32).toString('base64url'), deletion: { journalPath },
      auth: { store: authStore, policy, now: Date.now, mailer: { async sendLogin(_email, link) { links.push(decodeURIComponent(link.split('=')[1]!.split('&')[0]!)); } } } });
    apps.push(app);
    const f = via(app);
    const account = (extra: Partial<Parameters<typeof createAccountService>[0]> = {}) => createAccountService({ origin: '', fetch: f, deviceToken: () => 'device-secret', changed() {}, ...extra });
    /** Signs in through the client service: link request, then the confirmation of the mailed token. */
    async function signIn(service = account()) {
      await service.requestLink('player@example.com');
      service.receiveToken(links.at(-1)!);
      await service.confirm();
      return service;
    }
    return { app, f, store, authStore, links, account, signIn };
  }
  const kv = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); } }; };

  describe('wire contract', () => {
    it('the server registers every fixed route of the table with its method', async () => {
      const app = await server();
      await app.ready();
      for (const [name, r] of Object.entries(ROUTES)) {
        expect(app.hasRoute({ method: r.method, url: r.path }), name).toBe(true); // a `:param` path is the registered pattern
      }
    });
    it('derives the cloud-readiness paths from the table', () => {
      for (const r of [ROUTES.deviceCreate, ROUTES.syncPush, ROUTES.syncPull, ROUTES.accountSavesRead, ROUTES.accountSavesRestore, ROUTES.adminStats, ROUTES.replayShare]) expect(isCloudPath(r.path), r.path).toBe(true);
      for (const p of ['/account', '/account/login', '/ice', '/connect-failures', '/signal', '/replays/abc']) expect(isCloudPath(p), p).toBe(p.startsWith('/account'));
    });
    it('client transport round-trips device, push (with invalid) and pull against the app', async () => {
      const f = via(await server());
      const token = createTokenSource('', kv(), f);
      const t = fetchTransport('', token, f);
      const ok: SyncDoc = { key: 'streak:2', body: { cur: 3, best: 5 }, updatedAt: 100 };
      const bad = { key: 'stats:p1', body: 'nope', updatedAt: 101 } as SyncDoc;
      const res = await t.push([ok, bad]);
      expect(res).toEqual({ accepted: ['streak:2'], rejected: [], invalid: ['stats:p1'] });
      const pulled = await t.pull(0);
      expect(pulled.docs.map(d => d.key)).toEqual(['streak:2']);
      expect(pulled.cursor).toBeGreaterThan(0);
    });
  });

  describe('client reply guards against the real app', () => {
    it('account service: login, confirm, session, delete-link and logout', async () => {
      const s = await accountServer();
      const service = s.account();
      await service.requestLink('player@example.com');
      expect(service.view.status).toBe('sent'); // accountLogin
      service.receiveToken(s.links.at(-1)!);
      await service.confirm();
      expect(service.view.status).toBe('idle'); // accountConfirm
      expect(service.view.session).toMatchObject({ isAdmin: false, email: 'player@example.com' });
      await s.store.createDevice(hash('device-secret'));
      await service.refresh();
      expect(service.view.status).toBe('idle'); expect(service.view.session?.accountId).toBeTruthy(); // accountSession
      await service.requestDeletion();
      expect(service.view.deletionStatus).toBe('sent'); // accountDeleteLink
      await service.logout();
      expect(service.view.status).toBe('signed-out'); // accountLogout
    });
    it('account service: delete', async () => {
      const s = await accountServer();
      const service = await s.signIn(s.account({ beforeDelete: async () => true }));
      await s.store.createDevice(hash('device-secret'));
      await service.requestDeletion();
      service.receiveDeletionToken(s.links.at(-1)!);
      await service.confirmDeletion();
      expect(service.view.deletionStatus).toBe('deleted');
    });
    it('admin stats', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.authStore.setRole(service.view.session!.accountId, true);
      await service.refresh(); // the role change shows in a fresh session
      await service.requestLink('player@example.com');
      service.receiveToken(s.links.at(-1)!); await service.confirm();
      expect(service.view.session?.isAdmin).toBe(true);
      const admin = createAdminService({ origin: '', fetch: s.f, account: () => service.view, refreshAccount: () => service.refresh(), changed() {} });
      await admin.refresh();
      expect(admin.view.status).toBe('ready');
      expect(admin.view.stats?.accounts.total).toBe(1);
    });
    it('account saves: read, select, write, snapshots and restore', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.store.createDevice(hash('device-secret'));
      const headers = { Authorization: 'Bearer device-secret', 'Content-Type': 'application/json', 'X-CSRF-Token': service.view.session!.csrfToken };
      const call = async (route: { method: string; path: string; res: (v: unknown) => boolean }, body?: unknown) => {
        const res = await s.f(route.path, { method: route.method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        expect(res.status, route.path).toBe(200);
        const data = await res.json() as never;
        expect(route.res(data), route.path).toBe(true);
        return data as { revision: number; device: { revision: number }; snapshots: { id: string }[] };
      };
      const first = [{ key: 'streak:1', body: { cur: 1, best: 1 } }], second = [{ key: 'streak:1', body: { cur: 2, best: 2 } }];
      const read = await call(ROUTES.accountSavesRead);
      const selected = await call(ROUTES.accountSavesSelect, { local: first, accountRevision: 0, deviceRevision: read.device.revision, choice: 'local' });
      const written = await call(ROUTES.accountSavesWrite, { collection: second, revision: selected.revision });
      const { snapshots } = await call(ROUTES.accountSavesSnapshots);
      expect(snapshots.length).toBeGreaterThan(0);
      await call(ROUTES.accountSavesRestore, { snapshotId: snapshots[0]!.id, revision: written.revision, local: second });
    });
    it('ice servers', async () => {
      const app = await buildApp({ store: (await backend()).store, hashSecret: hash, newSecret: () => 'x', turn: { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(40) } });
      apps.push(app);
      const fallback = [{ urls: 'stun:fallback.example:3478' }];
      const servers = await fetchIceServers({ fetch: via(app), origin: '' }, fallback);
      expect(servers).toHaveLength(2); // the server's list, not the fallback
      expect(servers[1]).toMatchObject({ urls: ['turn:relay.example:3478?transport=udp'] });
      expect(servers[1]!.credential).toBeTruthy();
    });
    it('account replays and shares', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.store.createDevice(hash('device-secret'));
      const cloud = new ReplayCloud({ origin: '', fetch: s.f, deviceToken: () => 'device-secret' });
      cloud.connect({ accountId: service.view.session!.accountId, csrfToken: service.view.session!.csrfToken });
      const doc = { id: 'a2b', rules: { mode: 'bot' }, names: ['A', 'B'], score: [2, 0] } as never;
      await cloud.upload(doc);
      expect((await cloud.list()).map(r => r.id)).toEqual(['a2b']); // accountReplays, accountReplayPut
      expect(await cloud.load('a2b')).toMatchObject({ id: 'a2b' }); // accountReplayRead
      const shareId = await cloud.share(doc); // replayShare
      expect(await cloud.loadShared(shareId)).toMatchObject({ id: 'a2b' }); // replayShared
      await cloud.remove('a2b'); // accountReplayDelete: bodyless, so no JSON content type
      expect(await cloud.list()).toEqual([]);
    });
    it('fills path parameters URL-encoded', () => {
      expect(routePath(ROUTES.accountReplayRead.path, { id: 'a/b' })).toBe('/account/replays/a%2Fb');
      expect(routePath(ROUTES.accountSession.path)).toBe('/account');
    });
    it('rejects dot segments as path parameters', () => {
      expect(() => routePath(ROUTES.accountReplayRead.path, { id: '.' })).toThrow();
      expect(() => routePath(ROUTES.replayShared.path, { shareId: '..' })).toThrow();
      expect(routePath(ROUTES.accountReplayRead.path, { id: '..a' })).toBe('/account/replays/..a');
    });
  });

}
