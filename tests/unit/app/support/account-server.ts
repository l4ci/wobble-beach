import { vi } from 'vitest';
import { createAccountCloud } from '../../../../src/app/account-cloud';
import type { AccountReply } from '../../../../src/app/account-request';
import { memoryAccount, replyOf, type SentRequest } from '../memory-account';
import { MemoryRepository } from '../../../../src/storage/memory-repository';
import { KEYS } from '../../../../src/storage/keys';
import type { KeyValueStore } from '../../../../src/storage/kv-repository';
import type { AccountCollection } from '../../../../packages/shared/src/protocol';
import { normalizeCollection } from '../../../../src/storage/account-protocol';
import { carryOutfits } from '../../../../src/storage/sync-docs';
import { newProfileStats } from '../../../../src/profile/model';
import { fenceCollection, type ProfileView } from '../../../../packages/server/src/economy-fence';

export const collection = (name: string, games = 1): AccountCollection => normalizeCollection([
  { key: 'profile:p', body: { id: 'p', name, color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: ['plain'], skin: { id: 'plain', parts: [] } } },
  { key: 'stats:p', body: { ...newProfileStats(), games } },
])!;
export function server() {
  let account: { collection: AccountCollection; revision: number } | null = null;
  const devices = new Map<string, { collection: AccountCollection; revision: number; linked: boolean }>();
  /** Runs before a PUT is checked, e.g. to move the account under the request. */
  let beforePut: (() => void) | null = null;
  const log: (SentRequest & { body: Record<string, unknown> })[] = [];
  let offline = false;
  /** While set, the economy is live (#1347 T2): every write and select keeps the server's protected fields, as the real fence does. */
  let fence: ((c: AccountCollection) => AccountCollection) | null = null;
  const replied = (save: object) => replyOf(200, fence ? { ...save, economy: 'live' } : save);
  const json = (body: unknown, status = 200) => replyOf(status, body);
  /** The account side of the fake: a cookie session plus the deletion fence. */
  const web = { session: null as { accountId: string; isAdmin: boolean; csrfToken: string } | null, deleted: false, nextAccount: { accountId: 'a', isAdmin: false, csrfToken: 'csrf' } };
  const answer = vi.fn(async (req: SentRequest): Promise<AccountReply> => {
    if (offline) return replyOf(0);
    const { path } = req, method = req.method; const body = req.body ?? {};
    log.push({ ...req, body });
    if (path === '/account' || path.startsWith('/account/') && !path.startsWith('/v4')) {
      const account410 = web.deleted && method !== 'POST';
      if (path === '/account') return account410 ? json({}, 410) : web.session ? json(web.session) : json({}, 401);
      if (path === '/account/login' || path === '/account/delete-link') return json({ status: 'sent' }, 202);
      if (path === '/account/login/code') { web.session = { ...web.nextAccount }; return json(web.session); }
      if (path === '/account/confirm') { web.session = { ...web.nextAccount }; return json(web.session); }
      if (path === '/account/logout') { web.session = null; return replyOf(204, null); }
      if (path === '/account/delete') { web.session = null; web.deleted = true; return replyOf(204, null); }
      if (path === '/account/replays') return json({ replays: [] });
    }
    if (path === '/admin/stats') return json({}, 403);
    if (path === '/devices') { const secret = 'new-'+devices.size; devices.set(secret, { collection: [], revision: 0, linked: false }); return json({ secret }, 201); }
    const device = devices.get(req.device ?? ''); if (!device) return json({}, 403);
    if (path.endsWith('/select')) {
      if (body.accountRevision !== (account?.revision ?? 0) || body.deviceRevision !== device.revision) return json({ error: 'conflict' }, 409);
      if (body.choice !== 'local' && body.choice !== 'account') return json({ error: 'collection' }, 400);
      if (device.linked && body.choice === 'local') return json({ error: 'invalid-choice' }, 400);
      const chosen = body.choice === 'local' ? carryOutfits(body.local as AccountCollection, account?.collection ?? []) : account?.collection; if (!chosen) return json({ error: 'invalid-choice' }, 400);
      // One online save: the kept one goes to the account, the guest docs of this device are deleted, nothing is archived.
      account = { collection: fence ? fence(chosen as AccountCollection) : chosen as AccountCollection, revision: (account?.revision ?? 0)+1 }; device.collection = []; device.linked = true; return replied(account);
    }
    if (method === 'PUT') {
      beforePut?.();
      if (!device.linked || body.revision !== account?.revision) return json({}, 409);
      const known = carryOutfits(body.collection as AccountCollection, account!.collection), next = fence ? fence(known) : known;   // as the real stores (#2687)
      // A fenced write that changes nothing keeps the revision (`fencedNoChange`).
      if (fence && JSON.stringify(next) === JSON.stringify(account!.collection)) return replied(account!);
      account = { collection: next, revision: account!.revision+1 }; return replied(account);
    }
    if (path.includes('/saves/poll')) {
      const q = new URLSearchParams(path.split('?')[1] ?? '');
      if (q.get('account') === String(account?.revision ?? 'none') && q.get('device') === String(device.revision) && q.get('linked') === (device.linked ? '1' : '0')) return json({ unchanged: true });
    }
    return replied({ account, device });
  });
  const adapter = memoryAccount(answer);
  return { answer, requests: adapter.for, log, web, devices, get account() { return account; }, setAccount(name: string) { account = { collection: collection(name), revision: (account?.revision ?? 0)+1 }; },
    /** Turns the economy live with the server's `view` of each profile, or back to shadow with null. */
    live(view: ((profileId: string) => ProfileView) | null) { fence = view ? c => normalizeCollection(fenceCollection(c, view))! : null; },
    setCollection(docs: AccountCollection) { account = { collection: docs, revision: (account?.revision ?? 0)+1 }; }, onPut(fn: (() => void) | null) { beforePut = fn; }, offline(value: boolean) { offline = value; } };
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
  const pause = vi.fn(async () => {}), start = vi.fn(async () => {}), changed = vi.fn();
  const d = { guest: { repo: guest, pause, start }, kv, exclusive, genId: () => 'id', requests: s.requests, schedule: (ms: number, fn: () => void) => { delays.push(ms); timers.push(fn); }, canApplyIncoming: () => apply, hidden: () => hidden, canReloadNow: () => idle, changed, onAccountStoreWrite: (fn: () => void) => { foreign.push(fn); }, onCollectionChanged };
  let cloud = createAccountCloud(d);
  return { get cloud() { return cloud; }, guest, kv, data, exclusive, timers, delays, pause, start, changed, onCollectionChanged, foreign, setApply(v: boolean) { apply = v; }, setHidden(v: boolean) { hidden = v; }, setIdle(v: boolean) { idle = v; }, reboot() { cloud = createAccountCloud(d); return cloud; } };
}
