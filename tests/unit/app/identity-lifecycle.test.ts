import { describe, expect, it, vi } from 'vitest';
import { bindIdentityConsumers, createIdentity } from '../../../src/app/identity';
import { createAdminService } from '../../../src/app/admin-service';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayStore } from '../../../src/storage/replay-store';
import { client, json, server } from './support/account-server';

/**
 * Lifecycle of the account identity through the public services and a fake server: sign in, handover, sign out,
 * sign in again, delete. Every consumer (account cloud, replay cloud, admin, profile screen, main menu) logs into one
 * event list, together with the requests the server sees, so the order of side effects is pinned.
 */
async function rig() {
  const s = server();
  const c = await client(s);
  const events: string[] = [];
  const hooks = { lose: null as string | null, afterReply: null as ((path: string) => void) | null };
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const path = String(url).replace('/api', '');
    if (path === '/account/delete') events.push(`fence:${c.cloud.repo.root().disabled ? 'durable' : 'missing'}`);
    events.push(`${init?.method ?? 'GET'} ${path}`);
    if (path === hooks.lose) throw new Error('response lost');
    const res = await s.fetch(url, init);
    hooks.afterReply?.(path);
    return res;
  };
  const values = new Map<string, string>();
  const replayService = new ReplayService(new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } }));
  const replayCloud = new ReplayCloud({ origin: '/api', fetch, deviceToken: () => c.cloud.deviceSecret() });
  const connectReplay = replayCloud.connect.bind(replayCloud);
  replayCloud.connect = identity => { events.push(`replay-cloud:${identity?.accountId ?? 'guest'}`); connectReplay(identity); };
  replayService.setCloud(replayCloud);
  events.length = 0;
  const signOut = c.cloud.signOut.bind(c.cloud);
  c.cloud.signOut = async () => { events.push('cloud:signOut'); await signOut(); };
  // Registers through the same function as wire(): views first, then replays, then the cloud.
  const service = createIdentity({ origin: '/api', fetch, cloud: c.cloud });
  const admin = createAdminService({ origin: '/api', fetch, account: () => service.view, refreshAccount: () => service.refresh(), changed() {} });
  bindIdentityConsumers(service, {
    profile: () => events.push(`profile:${service.view.status}${service.view.busy ? '*' : ''}`),
    admin: () => { admin.syncAuth(); events.push(`admin:${admin.view.allowed ? 'allowed' : 'no'}`); },
    menu: () => events.push('menu'),
    replays: who => { replayService.connect(who); events.push('replays:render'); },
    cloud: who => { events.push(`cloud:connect:${who?.accountId ?? 'guest'}`); return c.cloud.connect(who); },
  });
  return { s, c, service, replayService, hooks, take: () => events.splice(0), settle: () => service.settled() };
}
type Rig = Awaited<ReturnType<typeof rig>>;
async function signIn(r: Rig) {
  await r.service.requestLink('player@example.com');
  r.service.receiveToken('grant');
  await r.service.confirm(); await r.settle();
}

describe('account identity lifecycle', () => {
  it('startup as guest connects every consumer once, in a fixed order', async () => {
    const r = await rig();
    await r.service.refresh(); await r.settle();
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "GET /account",
        "cloud:signOut",
        "profile:idle",
        "admin:no",
        "menu",
        "replay-cloud:guest",
        "replays:render",
        "cloud:connect:guest",
      ]
    `);
    expect(r.c.cloud.view.status).toBe('signed-out');
    expect(r.replayService.signedIn()).toBe(false);
  });

  it('a link request does not change the identity; confirming it hands the device over', async () => {
    const r = await rig();
    await r.service.refresh(); await r.settle(); r.take();
    await r.service.requestLink('player@example.com');
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "POST /account/login",
        "profile:sent",
        "admin:no",
        "menu",
      ]
    `);
    r.service.receiveToken('grant'); r.take();
    await r.service.confirm(); await r.settle();
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "POST /account/confirm",
        "profile:idle",
        "admin:no",
        "menu",
        "replay-cloud:a",
        "replays:render",
        "cloud:connect:a",
      ]
    `);
    expect(r.service.view.session?.accountId).toBe('a');
    expect(r.replayService.signedIn()).toBe(true);
    expect(r.c.cloud.view.status).toBe('ready');
  });

  it('signing out clears the cloud before the identity change reaches any consumer', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r); r.take();
    await r.service.logout(); await r.settle();
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "POST /account/logout",
        "cloud:signOut",
        "profile:signed-out",
        "admin:no",
        "menu",
        "replay-cloud:guest",
        "replays:render",
        "cloud:connect:guest",
      ]
    `);
    expect(r.service.view).toMatchObject({ session: null, status: 'signed-out' });
    expect(r.replayService.signedIn()).toBe(false);
    expect(r.c.cloud.view.scope).toBeNull();
  });

  async function pendingChoice() {
    const r = await rig(); r.s.setAccount('Remote'); await signIn(r);
    const remove = r.c.kv.remove; r.c.kv.remove = () => { throw new Error('remove refused'); };
    await r.c.cloud.resolve('other'); r.c.kv.remove = remove;
    await r.c.cloud.refresh();
    expect(r.c.cloud.view.status).toBe('conflict');
    expect(r.c.cloud.repo.root().selection).toBeDefined();
    r.take(); return r;
  }

  it('936 real logout refuses a pending save choice before revoking the server session; resolving then allows logout', async () => {
    const r = await pendingChoice(), session = r.service.view.session, staged = r.c.cloud.repo.root().selection;
    const conflict = r.c.cloud.view.conflict, before = r.c.cloud.view.status;
    expect(r.c.cloud.canSignOut()).toBe(false);
    expect(r.c.cloud.view.status).toBe(before);
    expect(r.c.cloud.view.conflict).toBe(conflict);
    expect(r.take()).toEqual([]);
    await r.service.logout(); await r.settle();
    expect(r.service.view.status).toBe('save-choice-pending');
    expect(r.take()).not.toContain('POST /account/logout');
    expect(r.s.web.session?.accountId).toBe('a');
    expect(r.service.view.session).toEqual(session);
    expect(r.c.cloud.view.status).toBe('conflict');
    expect(r.c.cloud.repo.root().selection).toEqual(staged);
    await r.c.cloud.resolve('local'); expect(r.c.cloud.view.status).toBe('ready');
    await r.service.logout(); await r.settle();
    expect(r.take()).toContain('POST /account/logout');
    expect(r.s.web.session).toBeNull();
    expect(r.service.view).toMatchObject({ session: null, status: 'signed-out' });
  });

  it('936 server-ended session preserves the pending choice through connect(null) and reopens it at sign-in', async () => {
    const r = await pendingChoice(), staged = r.c.cloud.repo.root().selection;
    r.s.web.session = null; await r.service.refresh(); await r.settle();
    expect(r.service.view).toMatchObject({ session: null, status: 'signed-out' });
    expect(r.take()).toContain('cloud:connect:guest');
    expect(r.c.cloud.view.status).toBe('signed-out');
    expect(r.c.cloud.repo.root().selection).toEqual(staged);
    await signIn(r);
    expect(r.c.cloud.view.status).toBe('conflict');
    expect(r.c.cloud.repo.root().selection).toEqual(staged);
    await r.c.cloud.resolve('local'); expect(r.c.cloud.view.status).toBe('ready');
  });

  it('signing in again after a sign out connects the same consumers again', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    await r.service.logout(); await r.settle(); r.take();
    await signIn(r);
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "POST /account/login",
        "profile:sent",
        "admin:no",
        "menu",
        "profile:idle",
        "admin:no",
        "menu",
        "profile:idle*",
        "admin:no",
        "menu",
        "POST /account/confirm",
        "profile:idle",
        "admin:no",
        "menu",
        "replay-cloud:a",
        "replays:render",
        "cloud:connect:a",
      ]
    `);
    expect(r.service.view.session?.accountId).toBe('a');
    expect(r.replayService.signedIn()).toBe(true);
    expect(r.c.cloud.view.status).toBe('ready');
  });

  it('deleting the account fences the cloud durably before the request, then returns every consumer to guest', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    r.service.receiveDeletionToken('delete-secret'); r.take();
    await r.service.confirmDeletion(); await r.settle();
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "fence:durable",
        "POST /account/delete",
        "profile:idle",
        "admin:no",
        "menu",
        "replay-cloud:guest",
        "replays:render",
        "cloud:connect:guest",
      ]
    `);
    expect(r.service.view).toMatchObject({ session: null, deletionStatus: 'deleted', pendingDeletion: false });
    expect(r.replayService.signedIn()).toBe(false);
    expect(r.c.cloud.view.status).toBe('disabled');
  });

  it('a 410 on refresh after deletion elsewhere disables the cloud before the consumers see guest', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    r.s.web.deleted = true; r.take();
    const before = r.s.log.length;
    await r.service.refresh(); await r.settle();
    expect(r.s.log.slice(before).find(e => e.path === '/account')?.init.headers).toMatchObject({ Authorization: 'Bearer device' });
    expect(r.take()).toMatchInlineSnapshot(`
      [
        "profile:idle*",
        "admin:no",
        "menu",
        "GET /account",
        "profile:cloud-deleted",
        "admin:no",
        "menu",
        "replay-cloud:guest",
        "replays:render",
        "cloud:connect:guest",
      ]
    `);
    expect(r.service.view).toMatchObject({ session: null, status: 'cloud-deleted' });
    expect(r.c.cloud.view.status).toBe('disabled');
  });

  it('admin access follows the identity: allowed once confirmed, closed again before sign out finishes', async () => {
    const r = await rig();
    r.s.web.nextAccount.isAdmin = true;
    await r.service.refresh(); await signIn(r);
    expect(r.take()).toContain('admin:allowed');
    await r.service.logout(); await r.settle();
    expect(r.take().filter(e => e.startsWith('admin:'))).toMatchInlineSnapshot(`
      [
        "admin:no",
        "admin:no",
      ]
    `);
  });

  it('announces an identity only when it really changes, and stops after unsubscribe', async () => {
    const r = await rig();
    const seen: (string | undefined)[] = [];
    const stop = r.service.subscribe(who => { seen.push(who?.accountId); });
    await r.service.refresh(); await r.service.refresh();
    expect(seen).toEqual([undefined]);
    await signIn(r); await r.service.refresh(); await r.service.refresh();
    expect(seen).toEqual([undefined, 'a']);
    stop(); await r.service.logout();
    expect(seen).toEqual([undefined, 'a']);
  });

  it('the deletion request carries the bound grant, and reading the link never consumes it', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    r.service.receiveDeletionToken('delete-secret'); r.take();
    await r.service.refresh();
    expect(r.service.view.pendingDeletion).toBe(true);
    expect(r.take().filter(e => e.startsWith('POST'))).toEqual([]);
    await r.service.confirmDeletion();
    expect(r.s.log.at(-1)).toMatchObject({ path: '/account/delete', body: { token: 'delete-secret', confirm: true }, init: { headers: { 'X-CSRF-Token': 'csrf' } } });
  });

  it('refuses deletion when the fence cannot be made durable, keeping grant, session and cloud', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    r.service.receiveDeletionToken('delete-secret'); r.take();
    r.c.kv.set = () => { throw new Error('quota'); };
    await r.service.confirmDeletion();
    expect(r.take().filter(e => e.startsWith('POST'))).toEqual([]);
    expect(r.service.view).toMatchObject({ deletionStatus: 'error', pendingDeletion: true });
    expect(r.service.view.session?.accountId).toBe('a');
  });

  it('a response-lost deletion never claims success and keeps the fence', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    r.service.receiveDeletionToken('delete-secret'); r.hooks.lose = '/account/delete'; r.take();
    await r.service.confirmDeletion(); await r.settle();
    expect(r.service.view).toMatchObject({ deletionStatus: 'error', pendingDeletion: true });
    expect(r.service.view.session?.accountId).toBe('a');
    expect(r.take().filter(e => !/^(profile|admin|menu)/.test(e))).toEqual(['fence:durable', 'POST /account/delete']);
    expect(r.c.cloud.view.status).toBe('disabled');
  });

  it('a 410 answering an obsolete bearer does not disable the cloud that was selected meanwhile', async () => {
    const r = await rig();
    r.s.web.deleted = true;
    r.hooks.afterReply = path => { if (path === '/account') r.c.kv.set('bv.sync.token', 'newer-device'); };
    await r.service.refresh(); await r.settle();
    expect(r.s.log[0].init.headers).toMatchObject({ Authorization: 'Bearer device' });
    expect(r.service.view).toMatchObject({ session: null, status: 'error' });
    expect(r.c.cloud.repo.root().disabled).toBeFalsy();
  });

  it('a session that already ended on the server still completes sign out and clears the cloud', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    r.s.web.session = null; r.take();
    await r.service.logout(); await r.settle();
    expect(r.service.view).toMatchObject({ session: null, status: 'signed-out' });
    expect(r.take().filter(e => e.startsWith('cloud:signOut'))).toHaveLength(1);
    expect(r.c.cloud.view.scope).toBeNull();
  });

  it('a reload after sign out keeps the signed-out notice and repeats the cloud cleanup once the server confirms it', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r);
    await r.service.logout(); await r.settle(); r.take();
    const reloaded = createIdentity({ origin: '/api', fetch: r.s.fetch, cloud: r.c.cloud });
    expect(reloaded.view.status).toBe('signed-out');
    await reloaded.refresh();
    expect(reloaded.view.status).toBe('signed-out');
    expect(r.take().filter(e => e === 'cloud:signOut')).toHaveLength(1);
    // Once the server has a session again the notice clears; an explicit logout then cleans up a second time.
    await signIn(r); r.take();
    await reloaded.refresh();
    expect(reloaded.view.status).toBe('idle');
    await reloaded.logout();
    expect(reloaded.view).toMatchObject({ session: null, status: 'signed-out' });
    expect(r.take().filter(e => e === 'cloud:signOut')).toHaveLength(1);
  });
});

/** The save cloud is linked, rebooted and connected, as after a page reload with an account scope on disk. */
async function linked() {
  const s = server(); const c = await client(s);
  const who = { accountId: 'a', csrfToken: 'csrf' };
  await c.cloud.connect(who); c.reboot(); await c.cloud.connect(who);
  return { s, c };
}
describe('account identity at boot with a linked account on disk', () => {
  it.each([
    ['network failure', 'error'], ['500', 'error'], ['503', 'unavailable'], ['timeout', 'error'],
  ] as const)('preserves the dirty account envelope when a boot %s is followed by a sign-in link request', async (failure, status) => {
    const { c } = await linked();
    const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Unsynced progress';
    await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
    const envelope = c.cloud.repo.root().accounts.a;
    expect(envelope.dirty).toBe(true);
    c.reboot();
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementationOnce(async () => {
      if (failure === 'network failure') throw new Error('offline');
      if (failure === 'timeout') return new Promise<Response>(() => {});
      return json({}, Number(failure));
    }).mockResolvedValueOnce(json({ status: 'sent' }, 202));
    const signOut = vi.spyOn(c.cloud, 'signOut');
    const identity = createIdentity({ origin: '/api', fetch, cloud: c.cloud, timeoutMs: 10 });
    identity.subscribe(who => c.cloud.connect(who));
    vi.useFakeTimers();
    try {
      const refresh = identity.refresh();
      if (failure === 'timeout') await vi.advanceTimersByTimeAsync(10);
      await refresh; await c.cloud.hold();
      expect(identity.view.status).toBe(status);
      await identity.requestLink('player@example.com'); await identity.settled();
      expect(identity.view.status).toBe('sent');
      expect(c.cloud.repo.scope).toBe('a');
      expect(c.cloud.repo.root().accounts.a).toEqual(envelope);
      expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Unsynced progress');
      expect(signOut).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('a confirmed 401 wipes the account envelope and shows the signed-out notice over the unchanged guest save', async () => {
    const { c } = await linked();
    const guest = await c.guest.loadProfiles();
    const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Unsynced account';
    await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
    c.reboot();
    const identity = createIdentity({ origin: '/api', fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(json({}, 401)), cloud: c.cloud });
    await identity.refresh();
    expect(identity.view).toMatchObject({ session: null, status: 'signed-out' });
    expect(c.cloud.repo.scope).toBeNull();
    expect(c.cloud.repo.root().accounts).toEqual({});
    expect(await c.cloud.repo.loadProfiles()).toEqual(guest);
    expect(await c.guest.loadProfiles()).toEqual(guest);
  });
  it('a code sign-in resolves only after the cloud reacted to the new identity', async () => {
    const r = await rig();
    await r.service.requestLink('player@example.com');
    r.take();
    await r.service.submitCode('123 456');
    const events = r.take();
    expect(events).toContain('POST /account/login/code');
    expect(events).toContain(`cloud:connect:${r.service.view.session!.accountId}`);
    expect(r.c.cloud.view.status).not.toBe('signed-out');
  });
});
