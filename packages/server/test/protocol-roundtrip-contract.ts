import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FEEDBACK_ROUTES, ROUTES, isCloudPath, routePath, type SyncDoc, type VisitMessage } from '@wobble/shared';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import { createAccountService } from '../../../src/app/account-service';
import { createAdminService } from '../../../src/app/admin-service';
import { createLeaderboard } from '../../../src/app/leaderboard';
import { accountRequestsFor, createAccountRequests } from '../../../src/app/account-request';
import { createVisitTracker } from '../../../src/app/visit-tracker';
import { createTokenSource, fetchTransport } from '../../../src/app/cloud-transport';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { loadAuthPolicy } from '../src/auth-config';
import { initializeDeletionJournal } from '../src/deletion-journal';
import { memoryVisitStore } from '../src/visit-store';

/** Both route tables of the contract. */
const ALL_ROUTES = { ...ROUTES, ...FEEDBACK_ROUTES };

/** The routes of the table that exist only with `MATCH_VERIFY=1` (#1078, dark). Every other route is always registered. */
const MATCH_VERIFY_ROUTES = { matchTicket: true, matchJoin: true, matchResult: true, matchCheckpoint: true, matchStatus: true, matchStart: true, matchRelease: true, matchPublicId: true, matchRankedPass: true, questVisit: true, questClaim: true, shopPurchase: true, shopSetPurchase: true, achievementClaim: true, achievementRewards: true, tournamentRegistration: true, accountEconomy: true, tournamentBracket: true } satisfies Partial<Record<keyof typeof ROUTES, true>>;

/** `seedRating` writes an account's rating as a settled ranked result would. */
type Backend = { store: NonNullable<AppDeps['store']>; authStore: NonNullable<AppDeps['auth']>['store']; seedRating(accountId: string, rating: number, games: number): Promise<void> };

/** The client services against the real app on top of one store pair. `backend` returns a clean pair per call. */
export function protocolRoundtrip(backend: () => Promise<Backend>): void {
  const apps: FastifyInstance[] = [];
  const dirs: string[] = [];
  afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); await Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true }))); });
  async function server(extra: Partial<AppDeps> = {}): Promise<FastifyInstance> {
    let n = 0;
    const app = await testApp({ store: (await backend()).store, newSecret: () => `secret-${++n}`, ...extra });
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
    const links: string[] = [], codes: string[] = [], signOutCodes: string[] = [], visits = memoryVisitStore(), { store, authStore, seedRating } = await backend();
    const policy = loadAuthPolicy({ AUTH_REQUESTS_PER_ADDRESS: '50', AUTH_REQUESTS_PER_IP: '100', AUTH_CONFIRM_PER_IP: '100', AUTH_SESSION_PER_SESSION: '1000', AUTH_SESSION_PER_IP: '1000' });
    const app = await testApp({ store, newSecret: () => randomBytes(32).toString('base64url'), deletion: { journalPath },
      visits: { store: visits },
      auth: { store: authStore, policy, mailer: { async sendSignOutCode(_email, code) { signOutCodes.push(code); },async sendLogin(_email, link, _purpose, code) { links.push(decodeURIComponent(link.split('=')[1]!.split('&')[0]!)); if (code) codes.push(code); } } } });
    apps.push(app);
    const f = via(app);
    const account = (extra: Partial<Parameters<typeof createAccountService>[0]> = {}) => createAccountService({ requests: accountRequestsFor({ origin: '', fetch: f }), deviceToken: () => 'device-secret', changed() {}, ...extra });
    /** Signs in through the client service: link request, then the confirmation of the mailed token. */
    async function signIn(service = account()) {
      await service.requestLink('player@example.com');
      service.receiveToken(links.at(-1)!);
      await service.confirm();
      return service;
    }
    return { app, f, store, authStore, links, codes, signOutCodes, visits, account, signIn, seedRating };
  }
  const kv = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); } }; };

  describe('wire contract', () => {
    // a `:param` path is the registered pattern
    const registered = (app: FastifyInstance) => Object.fromEntries(Object.entries(ALL_ROUTES).map(([name, r]) => [name, app.hasRoute({ method: r.method, url: r.path })]));
    it('the server registers every fixed route of the table with its method, except the dark ones while their flag is off', async () => {
      const app = await server();
      await app.ready();
      const expected = Object.fromEntries(Object.keys(ALL_ROUTES).map(name => [name, !(name in MATCH_VERIFY_ROUTES)]));
      expect(registered(app)).toEqual(expected);
    });
    it('registers every route of the table once MATCH_VERIFY is on', async () => {
      const app = await server({ matches: { enabled: true } });
      await app.ready();
      expect(registered(app)).toEqual(Object.fromEntries(Object.keys(ALL_ROUTES).map(name => [name, true])));
    });
    it('derives the cloud-readiness paths from the table', () => {
      for (const r of [ROUTES.deviceCreate, ROUTES.syncPush, ROUTES.syncPull, ROUTES.accountSavesRead, ROUTES.accountSavesWrite, ROUTES.adminStats, ROUTES.replayShare]) expect(isCloudPath(r.path), r.path).toBe(true);
      for (const p of ['/account', '/account/login', '/connect-failures', '/signal', '/replays/abc']) expect(isCloudPath(p), p).toBe(p.startsWith('/account'));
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
    it.each(['link', 'code'] as const)('records exactly one anonymous registration from the first %s sign-in', async method => {
      const s = await accountServer(), sent: Promise<unknown>[] = [], messages: VisitMessage[] = [], anonymous = via(s.app);
      let tick!: () => void;
      const tracker = createVisitTracker({
        send: msg => { messages.push(msg); const request = anonymous('/visit', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg) }); sent.push(request); return request; },
        beacon() {}, visibility: { hidden: () => false, onChange() {} }, onPageHide() {},
        schedule: fn => { tick = fn; return () => {}; },
        referrer: () => '', path: () => '/', host: () => 'wobble-beach.gg', newId: () => '11111111-1111-4111-8111-111111111111',
      });
      const service = s.account({ onRegistered: () => tracker.event('registered') });
      const signIn = async () => {
        await service.requestLink('player@example.com');
        if (method === 'link') { service.receiveToken(s.links.at(-1)!); await service.confirm(); }
        else await service.submitCode(s.codes.at(-1)!);
      };
      const registrations = () => messages.flatMap(m => m.events ?? []).filter(e => e.kind === 'registered').length;
      tracker.start(); await signIn(); tick();
      const first = registrations();
      await service.confirm(); await service.refresh(); tick();
      await service.logout(); await signIn(); tick();
      if (process.env.REGISTRATION_METRICS) console.info(`registration ${method}: first=${first}, later=${registrations() - first}`);
      await Promise.all(sent); await s.app.close(); apps.splice(apps.indexOf(s.app), 1);
      expect(first).toBe(1); expect(registrations() - first).toBe(0);
      const raw = s.visits.dump();
      expect(raw.events).toEqual([{ visitId: '11111111-1111-4111-8111-111111111111', seq: 1, at: expect.any(Number), kind: 'registered', mode: null }]);
      expect(raw.visits).toEqual([{ id: '11111111-1111-4111-8111-111111111111', startedAt: expect.any(Number), lastSeenAt: expect.any(Number), referrerHost: null, landingPath: '/' }]);
      expect(JSON.stringify(raw)).not.toContain('player@example.com');
      expect(JSON.stringify(raw)).not.toContain(service.view.session!.accountId);
      const at = raw.events[0]!.at, day = new Date(at).toISOString().slice(0, 10);
      await s.visits.rollUp(at + 2 * 86_400_000);
      expect(await s.visits.daily(day, day)).toContainEqual({ day, metric: 'registrations', key: '', value: 1 });
    });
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
      await service.requestSignOutOthers();
      expect(service.view.signOutOthers).toEqual({ stage: 'code', problem: null }); // accountLogoutOthersCode
      await service.confirmSignOutOthers(s.signOutCodes.at(-1)!);
      expect(service.view.signOutOthers).toEqual({ stage: 'done', problem: null }); // accountLogoutOthers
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
    it('leaderboard: the own line carries provisional from the server (#1438)', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.store.createDevice(hash('device-secret'));
      const board = createLeaderboard({
        api: createAccountRequests({ origin: '', fetch: s.f, identity: () => service.view.session, deviceToken: () => 'device-secret' }), changed() {}, country: () => 'XX', lastMode: () => null, now: () => 0, online: () => true,
        pageHidden: () => false, onVisibilityChange() {}, setInterval: () => { throw new Error('a round trip opens no screen'); }, clearInterval() {},
      });
      board.connect(service.view.session);
      const me = async (games: number) => { await s.seedRating(service.view.session!.accountId, 1100, games); await board.refresh(); return board.view(); };
      expect(await me(3)).toEqual({ status: 'ready', reply: expect.objectContaining({ me: { state: 'no-entry', rating: 1100, games: 3, provisional: true } }) });
      expect(await me(12)).toEqual({ status: 'ready', reply: expect.objectContaining({ me: { state: 'no-entry', rating: 1100, games: 12, provisional: false } }) });
    });
    it('admin stats', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.authStore.setRole(service.view.session!.accountId, true);
      await service.refresh(); // the role change shows in a fresh session
      await service.requestLink('player@example.com');
      service.receiveToken(s.links.at(-1)!); await service.confirm();
      expect(service.view.session?.isAdmin).toBe(true);
      const admin = createAdminService({ api: createAccountRequests({ origin: '', fetch: s.f, identity: () => service.view.session, deviceToken: () => 'device-secret' }), account: () => service.view, refreshAccount: () => service.refresh(), changed() {} });
      await admin.refresh();
      expect(admin.view.status).toBe('ready');
      expect(admin.view.stats?.accounts.total).toBe(1);
    });
    it('account saves: read, select and write', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.store.createDevice(hash('device-secret'));
      const headers = { Authorization: 'Bearer device-secret', 'Content-Type': 'application/json', 'X-CSRF-Token': service.view.session!.csrfToken };
      const call = async (route: { method: string; path: string; res: (v: unknown) => boolean }, body?: unknown) => {
        const res = await s.f(route.path, { method: route.method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        expect(res.status, route.path).toBe(200);
        const data = await res.json() as never;
        expect(route.res(data), route.path).toBe(true);
        return data as { revision: number; device: { revision: number }};
      };
      const first = [{ key: 'streak:1', body: { cur: 1, best: 1 } }], second = [{ key: 'streak:1', body: { cur: 2, best: 2 } }];
      const read = await call(ROUTES.accountSavesRead);
      const selected = await call(ROUTES.accountSavesSelect, { local: first, accountRevision: 0, deviceRevision: read.device.revision, choice: 'local' });
      const written = await call(ROUTES.accountSavesWrite, { collection: second, revision: selected.revision });
      expect(written.revision).toBe(selected.revision + 1);
    });
    it('serves no ICE discovery route: signalling names the STUN server and the TURN credentials', async () => {
      const app = await server({ turn: { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(40) } });
      expect(Object.values(ALL_ROUTES).map((r): string => r.path)).not.toContain('/ice');
      expect((await via(app)('/ice')).status).toBe(404);
    });
    it('account replays and shares', async () => {
      const s = await accountServer();
      const service = await s.signIn();
      await s.store.createDevice(hash('device-secret'));
      const cloud = new ReplayCloud({ requests: accountRequestsFor({ origin: '', fetch: s.f }), deviceToken: () => 'device-secret' });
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
