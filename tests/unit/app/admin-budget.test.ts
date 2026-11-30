import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp } from '../../../packages/server/src/app';
import { memoryStore } from '../../../packages/server/src/memory-store';
import { memoryAuthStore } from '../../../packages/server/src/auth-store';
import { memoryVisitStore } from '../../../packages/server/src/visit-store';
import { loadAuthPolicy } from '../../../packages/server/src/auth-config';
import { accountRequestsFor } from '../../../src/app/account-request';
import { arm, fire, initSchedule } from '../../../src/app/account-schedule';
import { createAdminService } from '../../../src/app/admin-service';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { ReplayService } from '../../../src/app/replay-service';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { encodeReplay } from '../../../src/storage/replay-codec';
import { ReplayStore } from '../../../src/storage/replay-store';
import type { AccountView } from '../../../src/ui/contracts/account';

const origin = 'https://wobble-beach.gg';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

const replay = (id: string) => encodeReplay({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] }, {
  id, createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
  colors: [['a', 'b'], ['c', 'd']], ballStyle: 0, build: 'test', marks: [], finalChecksum: 0, score: [0, 0], sets: [0, 0],
});

/** A signed-in admin with 20 account replays on a server with the default per-session budget, driven by the client's own modules. */
async function signedInAdmin() {
  let now = Date.UTC(2026, 10, 3), token = '', cookie = '';
  const store = memoryStore(() => now), auth = memoryAuthStore(id => store.admin.linkedDevices(id));
  const policy = loadAuthPolicy({});
  const app = await buildApp({ store, hashSecret: hash, newSecret: () => randomBytes(32).toString('hex'), cloudReady: () => true, visits: { store: memoryVisitStore() }, now: () => now,
    auth: { store: auth, policy, mailer: { async sendLogin(_email, link) { token = link.split('=')[1]!.split('&')[0]!; } } } });
  apps.push(app);
  const login = async () => {
    const asked = await app.inject({ method: 'POST', url: '/account/login', headers: { origin }, payload: { email: 'admin@example.com' } });
    const res = await app.inject({ method: 'POST', url: '/account/confirm', headers: { origin, 'x-wobble-confirm': '1', cookie: String(asked.headers['set-cookie']).split(';')[0] }, payload: { token } });
    cookie = String(res.headers['set-cookie']).split(';')[0]!;
    return res.json() as { accountId: string; csrfToken: string };
  };
  await auth.setRole((await login()).accountId, true); // drops the sessions: sign in again as admin
  const { accountId, csrfToken } = await login();
  await store.createDevice(hash('device'));

  const statuses: number[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    const res = await app.inject({ method: init.method as 'GET', url, headers: { origin, cookie, ...init.headers as Record<string, string> }, payload: init.body as string });
    statuses.push(res.statusCode);
    return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers: res.headers as Record<string, string> });
  }) as unknown as typeof fetch;
  const identity = { accountId, csrfToken };
  const requests = accountRequestsFor({ origin: '', fetch: doFetch });
  const api = requests({ identity: () => identity, deviceToken: () => 'device' });

  for (let i = 0; i < 20; i++) expect((await api.send(ROUTES.accountReplayPut, { params: { id: `r${i}` }, body: replay(`r${i}`) })).kind).toBe('ok');
  now += 60_000; statuses.length = 0; // the seeding minute is over

  const values = new Map<string, string>();
  const replays = new ReplayService(new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } }), () => now, new ReplayCloud({ requests, deviceToken: () => 'device' }));
  replays.connect(identity);
  const session = { accountId, csrfToken, isAdmin: true };
  const view = { enabled: true, session, busy: false, pendingConfirmation: false, pendingDeletion: false, status: 'idle' } as unknown as AccountView;
  const admin = createAdminService({ api, account: () => view, refreshAccount: async () => {}, changed() {}, now: () => now, schedule() {} });
  return { api, replays, admin, statuses };
}

/**
 * Save refreshes of one minute in which the save is written every second, timed by the client's schedule. Each refresh is
 * at most a poll and a push; both cost one budget token, so two polls stand for the pair.
 */
async function saveTrafficForOneMinute(api: Awaited<ReturnType<typeof signedInAdmin>>['api']): Promise<void> {
  let state = initSchedule(), pending: { id: number; at: number } | null = null;
  for (let t = 0; t < 60_000; t += 100) {
    if (t % 1_000 === 0) {
      const next = arm(state, { ms: 300, now: t, hidden: false, pendingPush: true });
      state = next.state;
      for (const fx of next.effects) pending = { id: fx.id, at: t + fx.delayMs };
    }
    if (pending && t >= pending.at) {
      const due = fire(state, pending.id); state = due.state; pending = null;
      if (due.refresh) for (let i = 0; i < 2; i++) await api.send(ROUTES.accountSavesPoll, { query: '?account=none&device=0&linked=0' });
    }
  }
}

describe('#1655 admin screen beside the background requests of the same session', () => {
  it('gets statistics and accounts after a minute of save refreshes, a heartbeat and three opens of the replay list', async () => {
    const f = await signedInAdmin();
    await saveTrafficForOneMinute(f.api);
    await f.api.send(ROUTES.accountHeartbeat);
    for (let i = 0; i < 3; i++) await f.replays.refresh();
    await f.admin.refresh();
    await f.admin.loadAccounts();
    expect({ stats: f.admin.view.status, accounts: f.admin.view.accountsStatus }).toEqual({ stats: 'ready', accounts: 'ready' });
    expect(f.replays.list()).toHaveLength(20);
    expect(f.statuses.filter(status => status === 429)).toEqual([]);
  });
});
