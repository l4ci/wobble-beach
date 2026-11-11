import { vi } from 'vitest';
import { createAccountCloud } from '../../../../src/app/account-cloud';
import { MemoryRepository } from '../../../../src/storage/memory-repository';
import { KEYS } from '../../../../src/storage/keys';
import type { KeyValueStore } from '../../../../src/storage/kv-repository';
import type { AccountCollection } from '../../../../packages/shared/src/protocol';
import { normalizeCollection } from '../../../../src/storage/account-protocol';
import { newProfileStats } from '../../../../src/profile/model';

export const collection = (name: string, games = 1): AccountCollection => normalizeCollection([
  { key: 'profile:p', body: { id: 'p', name, color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: ['plain'], skin: { id: 'plain', parts: [] } } },
  { key: 'stats:p', body: { ...newProfileStats(), games } },
])!;
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
export function server() {
  let account: { collection: AccountCollection; revision: number } | null = null;
  const devices = new Map<string, { collection: AccountCollection; revision: number; linked: boolean }>();
  const snapshots: { id: string; name: string; collection: AccountCollection; revision: number }[] = [];
  const log: { path: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  let offline = false;
  /** The account side of the fake: a cookie session plus the deletion fence. */
  const web = { session: null as { accountId: string; isAdmin: boolean; csrfToken: string } | null, deleted: false, nextAccount: { accountId: 'a', isAdmin: false, csrfToken: 'csrf' } };
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init = {}) => {
    if (offline) throw new Error('offline');
    const path = String(url).replace('/api', ''); const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
    log.push({ path, init, body });
    if (path === '/account' || path.startsWith('/account/') && !path.startsWith('/v3')) {
      const account410 = web.deleted && init.method !== 'POST';
      if (path === '/account') return account410 ? json({}, 410) : web.session ? json(web.session) : json({}, 401);
      if (path === '/account/login' || path === '/account/delete-link') return json({ status: 'sent' }, 202);
      if (path === '/account/login/code') { web.session = { ...web.nextAccount }; return json(web.session); }
      if (path === '/account/confirm') { web.session = { ...web.nextAccount }; return json(web.session); }
      if (path === '/account/logout') { web.session = null; return new Response(null, { status: 204 }); }
      if (path === '/account/delete') { web.session = null; web.deleted = true; return new Response(null, { status: 204 }); }
      if (path === '/account/replays') return json({ replays: [] });
    }
    if (path === '/admin/stats') return json({}, 403);
    if (path === '/devices') { const secret = 'new-'+devices.size; devices.set(secret, { collection: [], revision: 0, linked: false }); return json({ secret }, 201); }
    const secret = (init.headers as Record<string, string>).Authorization?.slice(7);
    const device = devices.get(secret); if (!device) return json({}, 403);
    if (path.endsWith('/snapshots')) return json({ snapshots });
    if (path.endsWith('/select')) {
      if (body.accountRevision !== (account?.revision ?? 0) || body.deviceRevision !== device.revision) return json({ error: 'conflict' }, 409);
      const options = { local: body.local, device: device.collection, account: account?.collection };
      const chosen = options[body.choice as keyof typeof options]; if (!chosen) return json({}, 400);
      for (const [name, value] of [['local', body.local], ['device', device.collection], ['account', account?.collection]] as const) if (value) snapshots.push({ id: 's'+snapshots.length, name, collection: value as AccountCollection, revision: account?.revision ?? 0 });
      account = { collection: chosen as AccountCollection, revision: (account?.revision ?? 0)+1 }; device.linked = true; return json(account);
    }
    if (path.endsWith('/restore')) {
      if (body.revision !== account?.revision) return json({}, 409);
      const snapshot = snapshots.find(s => s.id === body.snapshotId); if (!snapshot) return json({}, 404);
      snapshots.push({ id: 's'+snapshots.length, name: 'before restore', collection: body.local as AccountCollection, revision: account!.revision });
      account = { collection: snapshot.collection, revision: account!.revision+1 }; return json(account);
    }
    if (init.method === 'PUT') {
      if (!device.linked || body.revision !== account?.revision) return json({}, 409);
      account = { collection: body.collection as AccountCollection, revision: account!.revision+1 }; return json(account);
    }
    if (path.includes('/saves/poll')) {
      const q = new URLSearchParams(path.split('?')[1] ?? '');
      if (q.get('account') === String(account?.revision ?? 'none') && q.get('device') === String(device.revision) && q.get('linked') === (device.linked ? '1' : '0')) return json({ unchanged: true });
    }
    return json({ account, device });
  });
  return { fetch, log, web, devices, snapshots, get account() { return account; }, setAccount(name: string) { account = { collection: collection(name), revision: (account?.revision ?? 0)+1 }; }, offline(value: boolean) { offline = value; } };
}

export async function client(s: ReturnType<typeof server>, name = 'Local', secret = 'device') {
  const data = new Map<string, string>([[KEYS.syncToken, secret]]); let tail = Promise.resolve();
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const run = tail.then(fn); tail = run.then(() => {}, () => {}); return run; };
  const guest = new MemoryRepository(() => 'p', kv); const timers: (() => void)[] = [], delays: number[] = [];
  const remote = collection(name); await guest.saveProfiles(remote.filter(d => d.key.startsWith('profile:')).map(d => ({ ...(d.body as object), device: 'auto' })) as never, 'p');
  await guest.saveStats('p', { ...newProfileStats(), games: 1 }); await guest.initializeInputs({ hasFine: true, hasCoarse: false, hasTilt: false });
  s.devices.set(secret, { collection: collection('Device cloud'), revision: 2, linked: false });
  let apply = true, hidden = false, idle = true; const foreign: (() => void)[] = [];
  const onCollectionChanged = vi.fn(async (reason: string) => reason === 'incoming');
  const pause = vi.fn(async () => {}), start = vi.fn(async () => {});
  const d = { guest: { repo: guest, pause, start }, kv, exclusive, genId: () => 'id', origin: '/api', fetch: s.fetch, schedule: (ms: number, fn: () => void) => { delays.push(ms); timers.push(fn); }, canApplyIncoming: () => apply, hidden: () => hidden, canReloadNow: () => idle, changed() {}, onAccountStoreWrite: (fn: () => void) => { foreign.push(fn); }, onCollectionChanged };
  let cloud = createAccountCloud(d);
  return { get cloud() { return cloud; }, guest, kv, data, timers, delays, pause, start, onCollectionChanged, foreign, setApply(v: boolean) { apply = v; }, setHidden(v: boolean) { hidden = v; }, setIdle(v: boolean) { idle = v; }, reboot() { cloud = createAccountCloud(d); return cloud; } };
}
