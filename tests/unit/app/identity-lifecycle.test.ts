import { describe, expect, it } from 'vitest';
import { createAccountService } from '../../../src/app/account-service';
import { createAdminService } from '../../../src/app/admin-service';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayStore } from '../../../src/storage/replay-store';
import { client, server } from './support/account-server';

/**
 * Lifecycle of the account identity through the public services and a fake server: sign in, handover, sign out,
 * sign in again, delete. Every consumer (account cloud, replay cloud, admin, profile screen, main menu) logs into one
 * event list, together with the requests the server sees, so the order of side effects is pinned.
 */
async function rig() {
  const s = server();
  const c = await client(s);
  const events: string[] = [];
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const path = String(url).replace('/api', '');
    if (path === '/account/delete') events.push(`fence:${c.cloud.repo.root().disabled ? 'durable' : 'missing'}`);
    events.push(`${init?.method ?? 'GET'} ${path}`);
    return s.fetch(url, init);
  };
  const values = new Map<string, string>();
  const replayService = new ReplayService(new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } }));
  const replayCloud = new ReplayCloud({ origin: '/api', fetch, deviceToken: () => c.cloud.deviceSecret() });
  const connectReplay = replayCloud.connect.bind(replayCloud);
  replayCloud.connect = identity => { events.push(`replay-cloud:${identity?.accountId ?? 'guest'}`); connectReplay(identity); };
  replayService.setCloud(replayCloud);
  events.length = 0;
  // Mirrors the glue in wire(): the same callbacks, the same fan-out, the same identityKey.
  let identityKey: string | undefined;
  let accountConnection = Promise.resolve();
  const service = createAccountService({
    origin: '/api', fetch,
    deviceToken: () => c.cloud.deviceSecret(),
    wasSignedOut: () => { try { return !!c.cloud.repo.root().signedOut; } catch { return false; } },
    onSignedOut: async () => { events.push('cloud:signOut'); await c.cloud.signOut(); },
    beforeDelete: () => c.cloud.prepareDeletion(),
    onCloudDeleted: async device => {
      if (device && device !== c.cloud.deviceSecret() && !c.cloud.repo.root().disabled) return false;
      return c.cloud.prepareDeletion();
    },
    changed: () => {
      events.push(`profile:${service.view.status}${service.view.busy ? '*' : ''}`);
      admin.syncAuth(); events.push(`admin:${admin.view.allowed ? 'allowed' : 'no'}`);
      events.push('menu');
      const v = service.view;
      if (v.busy || v.status === 'error' || v.status === 'unavailable' || v.status === 'rate-limited') return;
      const key = v.session ? `${v.session.accountId}:${v.session.csrfToken}` : 'guest';
      if (key !== identityKey) {
        identityKey = key; replayService.connect(v.session); events.push('replays:render');
        events.push(`cloud:connect:${v.session?.accountId ?? 'guest'}`); accountConnection = c.cloud.connect(v.session);
      }
    },
  });
  const admin = createAdminService({ origin: '/api', fetch, account: () => service.view, refreshAccount: () => service.refresh(), changed() {} });
  return { s, c, service, replayService, take: () => events.splice(0), settle: () => accountConnection };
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
    expect(r.c.cloud.view.status).toBe('choose');
  });

  it('signing out clears the cloud before the identity change reaches any consumer', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r); await r.c.cloud.select('local'); r.take();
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

  it('signing in again after a sign out connects the same consumers again', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r); await r.c.cloud.select('local');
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
    await r.service.refresh(); await signIn(r); await r.c.cloud.select('local');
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
    expect(r.service.view).toMatchObject({ session: null, deletionStatus: 'deleted' });
    expect(r.replayService.signedIn()).toBe(false);
    expect(r.c.cloud.view.status).toBe('disabled');
  });

  it('a 410 on refresh after deletion elsewhere disables the cloud before the consumers see guest', async () => {
    const r = await rig();
    await r.service.refresh(); await signIn(r); await r.c.cloud.select('local');
    r.s.web.deleted = true; r.take();
    await r.service.refresh(); await r.settle();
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
});
