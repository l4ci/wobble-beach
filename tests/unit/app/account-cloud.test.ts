import { describe, expect, it, vi } from 'vitest';
import { createAccountCloud } from '../../../src/app/account-cloud';
import { createAccountService } from '../../../src/app/account-service';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normalizeCollection } from '../../../src/storage/account-protocol';
import type { AccountCollection } from '../../../packages/shared/src/protocol';
import { KEYS } from '../../../src/storage/keys';
import { newProfileStats } from '../../../src/profile/model';
import type { KeyValueStore } from '../../../src/storage/kv-repository';

const collection = (name: string, games = 1): AccountCollection => normalizeCollection([
  { key: 'profile:p', body: { id: 'p', name, color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: ['plain'], skin: { id: 'plain', parts: [] } } },
  { key: 'stats:p', body: { ...newProfileStats(), games } },
])!;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function server() {
  let account: { collection: AccountCollection; revision: number } | null = null;
  const devices = new Map<string, { collection: AccountCollection; revision: number; linked: boolean }>();
  const snapshots: { id: string; name: string; collection: AccountCollection; revision: number }[] = [];
  const log: { path: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  let offline = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init = {}) => {
    if (offline) throw new Error('offline');
    const path = String(url).replace('/api', ''); const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
    log.push({ path, init, body });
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
    return json({ account, device });
  });
  return { fetch, log, devices, snapshots, get account() { return account; }, setAccount(name: string) { account = { collection: collection(name), revision: (account?.revision ?? 0)+1 }; }, offline(value: boolean) { offline = value; } };
}
async function client(s: ReturnType<typeof server>, name = 'Local', secret = 'device') {
  const data = new Map<string, string>([[KEYS.syncToken, secret]]); let tail = Promise.resolve();
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const run = tail.then(fn); tail = run.then(() => {}, () => {}); return run; };
  const guest = new MemoryRepository(() => 'p', kv); const timers: (() => void)[] = [], delays: number[] = [];
  const remote = collection(name); await guest.saveProfiles(remote.filter(d => d.key.startsWith('profile:')).map(d => ({ ...(d.body as object), device: 'auto' })) as never, 'p');
  await guest.saveStats('p', { ...newProfileStats(), games: 1 }); await guest.initializeInputs!({ hasFine: true, hasCoarse: false, hasTilt: false });
  s.devices.set(secret, { collection: collection('Device cloud'), revision: 2, linked: false });
  let apply = true;
  const onCollectionChanged = vi.fn(async (reason: string) => reason === 'incoming');
  const pause = vi.fn(async () => {}), start = vi.fn(async () => {});
  const d = { guest: { repo: guest, pause, start }, kv, exclusive, genId: () => 'id', origin: '/api', fetch: s.fetch, schedule: (ms: number, fn: () => void) => { delays.push(ms); timers.push(fn); }, canApplyIncoming: () => apply, changed() {}, onCollectionChanged };
  let cloud = createAccountCloud(d);
  return { get cloud() { return cloud; }, guest, kv, data, timers, delays, pause, start, onCollectionChanged, setApply(v: boolean) { apply = v; }, reboot() { cloud = createAccountCloud(d); return cloud; } };
}
const identity = { accountId: 'a', csrfToken: 'csrf' };
async function linked(s: ReturnType<typeof server>) { const c = await client(s); await c.cloud.connect(identity); await c.cloud.select('local'); c.reboot(); await c.cloud.connect(identity); return c; }

it.each([
  ['network failure', 'error'], ['500', 'error'], ['503', 'unavailable'], ['timeout', 'error'],
] as const)('preserves the dirty account envelope when a boot %s is followed by a sign-in link request', async (failure, status) => {
  const c = await linked(server());
  const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Unsynced progress';
  await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
  const envelope = c.cloud.repo.root().accounts.a;
  expect(envelope.dirty).toBe(true);
  c.reboot();
  let connection = Promise.resolve();
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementationOnce(async () => {
    if (failure === 'network failure') throw new Error('offline');
    if (failure === 'timeout') return new Promise<Response>(() => {});
    return json({}, Number(failure));
  }).mockResolvedValueOnce(json({ status: 'sent' }, 202));
  const onSignedOut = vi.fn(() => c.cloud.signOut());
  const service = createAccountService({ origin: '/api', fetch, onSignedOut, timeoutMs: 10, changed() {
    const v = service.view;
    if (!v.busy && v.status === 'sent') connection = c.cloud.connect(v.session);
  } });
  vi.useFakeTimers();
  try {
    const refresh = service.refresh();
    if (failure === 'timeout') await vi.advanceTimersByTimeAsync(10);
    await refresh; await c.cloud.hold();
    expect(service.view.status).toBe(status);
    await service.requestLink('player@example.com'); await connection;
    expect(service.view.status).toBe('sent');
    expect(c.cloud.repo.scope).toBe('a');
    expect(c.cloud.repo.root().accounts.a).toEqual(envelope);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Unsynced progress');
    expect(onSignedOut).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it('disconnecting a live identity pauses sync and preserves the dirty account copy', async () => {
  const c = await linked(server());
  const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Still local';
  await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
  const envelope = c.cloud.repo.root().accounts.a;
  c.pause.mockClear();
  await c.cloud.connect(null);
  expect(c.pause).toHaveBeenCalled();
  expect(c.cloud.view.status).toBe('signed-out');
  expect(c.cloud.repo.scope).toBe('a');
  expect(c.cloud.repo.root().accounts.a).toEqual(envelope);
});

it('a confirmed 401 at boot wipes the account envelope and shows the signed-out notice over the unchanged guest save', async () => {
  const c = await linked(server());
  const guest = await c.guest.loadProfiles();
  const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Unsynced account';
  await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
  c.reboot();
  const service = createAccountService({
    origin: '/api', fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(json({}, 401)),
    wasSignedOut: () => !!c.cloud.repo.root().signedOut,
    onSignedOut: () => c.cloud.signOut(), changed() {},
  });
  await service.refresh();
  expect(service.view).toMatchObject({ session: null, status: 'signed-out' });
  expect(c.cloud.repo.scope).toBeNull();
  expect(c.cloud.repo.root().accounts).toEqual({});
  expect(await c.cloud.repo.loadProfiles()).toEqual(guest);
  expect(await c.guest.loadProfiles()).toEqual(guest);
});

describe('223 account collection controller', () => {
  it('pauses guest first, exposes local/device/account separately and sends complete CAS selection with credentials+CSRF', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s);
    const guestBefore = [...c.data]; await c.cloud.connect(identity);
    expect(c.pause).toHaveBeenCalled(); expect(c.cloud.view.status).toBe('choose');
    expect(c.cloud.view.candidates.map(x => x.source)).toEqual(['local', 'device', 'account']);
    await c.cloud.select('account');
    expect(s.log.at(-1)).toMatchObject({ path: '/v3/account/saves/select', init: { credentials: 'same-origin', headers: { Authorization: 'Bearer device', 'X-CSRF-Token': 'csrf' } }, body: { choice: 'account', accountRevision: 1, deviceRevision: 2 } });
    for (const [key, value] of guestBefore) expect(c.data.get(key)).toBe(value);
    expect(c.cloud.view.scope).toBe('a'); expect(s.snapshots.map(x => x.name)).toEqual(['local', 'device', 'account']);
    expect(c.onCollectionChanged).toHaveBeenCalledWith('explicit');
  });
  it('pushes revision-bound full collections, and a second device pulls clean updates while in the menu', async () => {
    const s = server(); const a = await linked(s); const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.select('account'); b.reboot(); await b.cloud.connect(identity);
    // A discovers B's selection revision before its next write.
    await a.cloud.refresh();
    const profiles = await a.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Changed by A';
    await a.cloud.repo.saveProfiles(profiles.profiles, 'p'); await a.cloud.refresh();
    expect(s.log.at(-1)?.init.method).toBe('PUT');
    await b.cloud.refresh();
    expect((await b.cloud.repo.loadProfiles()).profiles[0].name).toBe('Changed by A');
    expect(b.onCollectionChanged).toHaveBeenCalledWith('incoming');
    expect(b.cloud.view.status).toBe('ready');
  });
  it('pushes a dirty collection when another device selected the unchanged account before the next poll', async () => {
    const s = server(); const a = await linked(s); const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.select('account');
    expect(a.cloud.repo.state()?.revision).toBe(1);
    expect(s.account?.revision).toBe(2);

    const profiles = await a.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Before poll A';
    expect((await a.cloud.repo.saveProfiles(profiles.profiles, 'p')).ok).toBe(true);
    await a.cloud.refresh();

    expect(a.cloud.view.status).toBe('ready');
    expect(a.cloud.repo.state()).toMatchObject({ revision: 3, dirty: false });
    expect(s.log.at(-1)).toMatchObject({ init: { method: 'PUT' }, body: { revision: 2 } });
    b.reboot(); await b.cloud.connect(identity);
    expect((await b.cloud.repo.loadProfiles()).profiles[0].name).toBe('Before poll A');
    expect(b.cloud.view.status).toBe('ready');
  });
  it('defers the entire incoming adoption during gameplay and shows conflict if local edits then diverge', async () => {
    const s = server(); const c = await linked(s); c.setApply(false); s.setAccount('Remote change');
    await c.cloud.refresh(); expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect(c.cloud.view.status).toBe('pending');
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'Offline change'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    c.setApply(true); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('conflict');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Offline change');
    expect(s.account?.collection[0].body).toMatchObject({ name: 'Remote change' });
  });
  it('offline edits survive retries; a dirty divergence needs explicit selection and preserves both versions', async () => {
    const s = server(); const c = await linked(s); s.offline(true);
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'Offline'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    await c.cloud.refresh(); expect(c.cloud.repo.state()?.dirty).toBe(true);
    s.offline(false); s.setAccount('Other device'); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('conflict'); await c.cloud.select('local');
    expect(s.snapshots.some(v => (v.collection[0]?.body as { name?: string })?.name === 'Other device')).toBe(true);
    expect(s.account?.collection[0].body).toMatchObject({ name: 'Offline' });
  });
  it('lists recoverable snapshots and restores with current revision plus local backup, invalidating removed input recovery', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.loadSnapshots(); expect(c.cloud.view.snapshots.length).toBeGreaterThan(0);
    const snapshot = c.cloud.view.snapshots.find(v => v.name === 'device')!;
    await c.cloud.restore(snapshot.id);
    expect(s.log.at(-1)?.body).toMatchObject({ snapshotId: snapshot.id, revision: 1 });
    expect(s.log.at(-1)?.body.local).toBeDefined();
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Device cloud');
  });
  it('sign out removes the local account collection, preserves guest data and restores cloud directly after login', async () => {
    const s = server(); const c = await linked(s);
    const guestBefore = [...c.data].filter(([key]) => key !== 'bv.accounts.v1');
    const staleWriter = c.cloud; c.reboot();
    await c.cloud.connect(identity);
    const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Stale offline copy';
    await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
    expect(c.cloud.repo.state()?.dirty).toBe(true);
    // Server account data differs from the pending device copy.
    s.setAccount('Latest cloud');
    await c.cloud.signOut();
    expect(c.cloud.view.scope).toBeNull();
    expect(c.cloud.repo.root().accounts).toEqual({});
    expect([...c.data].filter(([key]) => key !== 'bv.accounts.v1')).toEqual(guestBefore);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect((await staleWriter.repo.saveStats('p', { ...newProfileStats(), games: 99 })).ok).toBe(false);
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('ready');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Latest cloud');
    expect(s.log.filter(x => x.path.endsWith('/select'))).toHaveLength(1);
    expect(c.start).not.toHaveBeenCalled();
  });
  it('requires an explicit fresh-device action before another account can link; never overwrites the original guest token', async () => {
    const s = server(); const c = await linked(s); await c.cloud.connect({ accountId: 'b', csrfToken: 'other' });
    expect(c.cloud.view.status).toBe('device-bound'); const before = s.log.length;
    await c.cloud.refresh(); expect(s.log.length).toBe(before);
    await c.cloud.newDevice(); expect(s.log.some(x => x.path === '/devices')).toBe(true);
    expect(s.log.find(x => x.path === '/devices')?.init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': 'other' } });
    expect(c.kv.get(KEYS.syncToken)).toBe('device'); expect(c.cloud.view.status).toBe('choose');
  });
  it('reports a held guest save in the view', async () => {
    const s = server(); const c = await client(s);
    expect(c.cloud.view.guestHeld).toBe(false);
    await c.cloud.hold();
    expect(c.cloud.view.guestHeld).toBe(true);
  });
  it('holds guest uploads on a pending email or uncertain authentication even without a collection scope', async () => {
    const s = server(); const c = await client(s); await c.cloud.hold(); await c.cloud.start();
    expect(c.start).not.toHaveBeenCalled(); expect(c.cloud.view.scope).toBeNull();
  });
});

describe('223 account response boundaries', () => {
  it('a stale response from a previous account session cannot enter a newer scope or become its outbox base', async () => {
    const s = server(); const c = await linked(s);
    let resolve!: (response: Response) => void;
    s.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const pending = c.cloud.refresh();
    await c.cloud.connect({ accountId: 'b', csrfToken: 'new-csrf' });
    resolve(json({ account: { collection: collection('Old account reply'), revision: 99 }, device: { collection: [], revision: 1, linked: true } }));
    await pending;
    expect(c.cloud.view.scope).toBe('a');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect(c.cloud.repo.state()?.revision).not.toBe(99);
  });
  it('401 pauses account requests until explicit reconnect and never starts guest backup', async () => {
    const s = server(); const c = await linked(s);
    s.fetch.mockResolvedValueOnce(json({}, 401)); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('signed-out'); const count = s.log.length;
    await c.cloud.refresh();
    for (const timer of c.timers.splice(0)) timer();
    await Promise.resolve();
    expect(s.log.length).toBe(count); expect(c.start).not.toHaveBeenCalled();
    await c.cloud.connect(identity); expect(c.cloud.view.status).toBe('ready');
  });
  it('a quota failure after server selection keeps the old local namespace and all original data', async () => {
    const s = server(); const c = await client(s); await c.cloud.connect(identity);
    const before = [...c.data]; const set = c.kv.set;
    c.kv.set = () => { throw new Error('quota'); };
    await c.cloud.select('local');
    expect(c.cloud.view.status).toBe('local-error'); expect(c.cloud.view.scope).toBeNull();
    expect([...c.data]).toEqual(before); expect(s.snapshots.some(x => x.name === 'local')).toBe(true);
    c.kv.set = set;
  });
  it('unacknowledged or raced hydration keeps saves fenced instead of letting stale application state overwrite the collection', async () => {
    const s = server(); const c = await linked(s); c.onCollectionChanged.mockResolvedValue(false);
    s.setAccount('Remote'); await c.cloud.refresh();
    expect((await c.cloud.repo.saveStats('p', newProfileStats())).ok).toBe(false);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Remote');
  });
  it('a stale account revision never overwrites the server; fresh candidates can be explicitly selected after conflict', async () => {
    const s = server(); s.setAccount('Before'); const c = await client(s); await c.cloud.connect(identity);
    s.setAccount('Concurrent'); await c.cloud.select('local');
    expect(c.cloud.view.status).toBe('conflict'); expect(c.cloud.view.scope).toBeNull();
    expect(s.account?.collection[0].body).toMatchObject({ name: 'Concurrent' });
    await c.cloud.refresh(); await c.cloud.select('account');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Concurrent');
  });
});

describe('223 adoption preservation', () => {
  it('does not send a destructive selection until local input migration has completed', async () => {
    const s = server(); const c = await client(s); c.data.delete(KEYS.settings);
    await c.cloud.connect(identity); await c.cloud.select('local');
    expect(s.log.some(x => x.path.endsWith('/select'))).toBe(false);
    expect(c.cloud.view.status).toBe('local-error');
  });
});

describe('223 acknowledgement crash recovery', () => {
  it('keeps a dirty outbox after local acknowledgement failure and recognizes its already-committed collection on retry', async () => {
    const s = server(); const c = await linked(s);
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'New name'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    const original = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
    await c.cloud.refresh(); expect(c.cloud.repo.state()?.dirty).toBe(true);
    expect(s.account?.collection[0].body).toMatchObject({ name: 'New name' });
    c.kv.set = original; const writes = s.log.filter(x => x.init.method === 'PUT').length;
    await c.cloud.refresh(); expect(c.cloud.repo.state()?.dirty).toBe(false);
    expect(s.log.filter(x => x.init.method === 'PUT')).toHaveLength(writes);
  });
});

describe('223 persistent cloud disable and explicit reactivation', () => {
  it('durably disables before deletion, remains playable, and never sends the account copy as guest after reload', async () => {
    const s = server(); const c = await linked(s); const before = s.log.length;
    expect(await c.cloud.prepareDeletion()).toBe(true);
    expect(c.cloud.view.status).toBe('disabled');
    expect((await c.cloud.repo.saveStats('p', { ...newProfileStats(), games: 10 })).ok).toBe(true);
    await c.cloud.refresh(); await c.cloud.start(); expect(s.log.length).toBe(before);
    c.reboot(); await c.cloud.connect(identity); await c.cloud.start();
    expect(c.cloud.view.status).toBe('disabled'); expect((await c.cloud.repo.loadStats('p')).games).toBe(10);
    expect(s.log.length).toBe(before); expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it('only a fresh explicit device plus a visible collection choice can clear the persistent disable marker', async () => {
    const s = server(); const c = await linked(s); await c.cloud.prepareDeletion();
    await c.cloud.reactivate();
    expect([...s.log].reverse().find(x => x.path === '/devices')?.init.headers).not.toHaveProperty('Authorization');
    expect(c.cloud.repo.root().disabled).toBe(true); expect(c.cloud.view.status).toBe('choose');
    await c.cloud.select('local');
    expect(c.cloud.repo.root().disabled).toBe(false);
    expect(c.cloud.repo.state()?.deviceToken).not.toBe('device'); expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it('another tab observing the marker stops existing account requests but retains its local repository', async () => {
    const s = server(); const c = await linked(s); const first = c.cloud; const second = c.reboot(); await second.connect(identity);
    await first.prepareDeletion(); const count = s.log.length;
    await second.refresh(); expect(s.log.length).toBe(count); expect(second.view.status).toBe('disabled');
    expect((await second.repo.loadProfiles()).profiles[0].name).toBe('Local');
  });
  it('a typed410 from an account operation persists disable across reboot without resetting bearer or creating a new device', async () => {
    const s = server(); const c = await linked(s); s.fetch.mockResolvedValueOnce(json({ error: 'cloud-deleted' }, 410));
    await c.cloud.refresh(); expect(c.cloud.repo.root().disabled).toBe(true);
    const count = s.log.length; c.reboot(); await c.cloud.connect(identity); await c.cloud.refresh(); await c.cloud.start();
    expect(s.log.length).toBe(count); expect(c.cloud.repo.state()?.deviceToken).toBe('device');
    expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it('storage failure prevents a deletion fence from claiming durability, and still pauses the current tab network', async () => {
    const s = server(); const c = await linked(s); const original = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
    expect(await c.cloud.prepareDeletion()).toBe(false); expect(c.cloud.view.status).toBe('local-error');
    const count = s.log.length; await c.cloud.start(); expect(s.log.length).toBe(count);
    c.kv.set = original;
  });
});

describe('223 disabled account identity discovery', () => {
  it('probes an unaware retained bearer once, then omits it after the durable marker including a fresh-login restart', async () => {
    const s = server(); const c = await linked(s);
    expect(c.cloud.deviceSecret()).toBe('device');
    await c.cloud.prepareDeletion(); expect(c.cloud.deviceSecret()).toBeNull();
    c.reboot(); expect(c.cloud.deviceSecret()).toBeNull();
    await c.cloud.connect({ accountId: 'new-identity', csrfToken: 'new-session' });
    const count = s.log.length; await c.cloud.start();
    expect(c.cloud.view.status).toBe('disabled'); expect(s.log.length).toBe(count);
    expect(c.cloud.repo.root().accounts.a.deviceToken).toBe('device');
  });
});

describe('223 stale revocation responses', () => {
  it('a delayed410 from an old scope cannot disable a newly selected account or supply its discovery bearer', async () => {
    const s = server(); const c = await linked(s);
    let resolve!: (response: Response) => void;
    s.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const old = c.cloud.refresh(); const capture = await c.cloud.repo.capture();
    await c.cloud.repo.activate({ accountId: 'b', collection: capture.collection, revision: 1, deviceToken: 'fresh-b-device', capture, transferPreferences: false });
    resolve(json({ error: 'cloud-deleted' }, 410)); await old;
    expect(c.cloud.repo.root().disabled).toBe(false);
    expect(c.cloud.deviceSecret()).toBe('fresh-b-device');
  });
});


describe('request deadline state boundary', () => {
  it('a device body arriving after the production deadline cannot bind a new secret', async () => {
    vi.useFakeTimers();
    try {
      const s = server(); const c = await linked(s);
      await c.cloud.connect({ accountId: 'b', csrfToken: 'new-csrf' });
      let resolve!: (body: unknown) => void;
      const response = json({});
      vi.spyOn(response, 'json').mockReturnValue(new Promise(done => { resolve = done; }));
      s.fetch.mockResolvedValueOnce(response);
      const pending = c.cloud.newDevice();
      expect(s.fetch.mock.calls.at(-1)).toMatchObject(['/api/devices', { credentials: 'same-origin', headers: { 'X-CSRF-Token': 'new-csrf' } }]);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(c.cloud.view.busy).toBe(true);
      await vi.advanceTimersByTimeAsync(1); await pending;
      expect(c.cloud.view.status).toBe('error');
      const count = s.fetch.mock.calls.length;
      resolve({ secret: 'late-secret' });
      await vi.advanceTimersByTimeAsync(0);
      await c.cloud.refresh();
      expect(s.fetch).toHaveBeenCalledTimes(count);
      expect(c.cloud.repo.root().accounts.a.deviceToken).toBe('device');
      expect(c.kv.get(KEYS.syncToken)).toBe('device');
    } finally { vi.useRealTimers(); }
  });
  it.each([[403, 'device-bound'], [409, 'conflict'], [429, 'rate-limited'], [426, 'error'], [404, 'error'], [500, 'error']] as const)('preserves save HTTP %s as %s', async (code, status) => {
    const s = server(); const c = await linked(s);
    s.fetch.mockResolvedValueOnce(json({}, code));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe(status);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
  });
  it('idles at a slow poll, honors 429 Retry-After, backs off on errors and still syncs local changes promptly', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.refresh();
    expect(c.delays.at(-1)).toBeGreaterThanOrEqual(10_000);
    s.fetch.mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('rate-limited');
    expect(c.delays.at(-1)).toBeGreaterThanOrEqual(59_000);
    const n = c.delays.length;
    const p = await c.cloud.repo.loadProfiles(); p.profiles[0].name = 'During backoff'; await c.cloud.repo.saveProfiles(p.profiles, 'p');
    expect(c.delays.slice(n).every(ms => ms >= 59_000)).toBe(true);
    s.fetch.mockResolvedValueOnce(json({}, 500)); const e1 = (await c.cloud.refresh(), c.delays.at(-1)!);
    s.fetch.mockResolvedValueOnce(json({}, 500)); await c.cloud.refresh();
    expect(c.delays.at(-1)!).toBeGreaterThan(e1);
  });
  it('a local write replaces a pending idle timer with a prompt one', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.refresh();
    expect(c.delays.at(-1)!).toBeGreaterThanOrEqual(10_000);
    const p = await c.cloud.repo.loadProfiles(); p.profiles[0].name = 'Prompt'; await c.cloud.repo.saveProfiles(p.profiles, 'p');
    expect(c.delays.at(-1)!).toBeLessThanOrEqual(300);
    const before = s.log.length; c.timers.at(-1)!(); await vi.waitFor(() => expect(s.log.slice(before).some(l => l.init.method === 'PUT')).toBe(true));
  });
  it('a 410 arriving after the production deadline cannot disable the retained account', async () => {
    vi.useFakeTimers();
    try {
      const s = server(); const c = await linked(s);
      let resolve!: (response: Response) => void;
      s.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
      const pending = c.cloud.refresh();
      await vi.advanceTimersByTimeAsync(14_999);
      expect(c.cloud.view.busy).toBe(true);
      await vi.advanceTimersByTimeAsync(1); await pending;
      expect(c.cloud.view.status).toBe('error');
      resolve(json({ error: 'cloud-deleted' }, 410));
      await vi.advanceTimersByTimeAsync(0);
      expect(c.cloud.repo.root().disabled).toBe(false);
      expect(c.cloud.view.status).toBe('error');
      expect(c.cloud.deviceSecret()).toBe('device');
    } finally { vi.useRealTimers(); }
  });
});

it('preserves disabled local copies on sign-out and leaves guest writes available on a fresh device', async () => {
  const s = server(); const c = await linked(s); await c.cloud.prepareDeletion();
  await c.cloud.signOut();
  expect(c.cloud.view.status).toBe('disabled');
  expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
  const fresh = await client(server()); await fresh.cloud.signOut();
  expect(fresh.pause).not.toHaveBeenCalled();
  expect((await fresh.cloud.repo.saveStats('p', { ...newProfileStats(), games: 7 })).ok).toBe(true);
});
it('fences writes when the atomic sign-out commit fails and allows a later retry', async () => {
  const c = await linked(server()); const before = c.kv.get('bv.accounts.v1');
  const set = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
  await c.cloud.signOut();
  expect(c.cloud.view.status).toBe('local-error');
  expect(c.kv.get('bv.accounts.v1')).toBe(before);
  expect((await c.cloud.repo.saveStats('p', newProfileStats())).ok).toBe(false);
  c.kv.set = set; await c.cloud.signOut();
  expect(c.cloud.view.scope).toBeNull(); expect(c.cloud.repo.root().accounts).toEqual({});
});
