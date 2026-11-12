import { describe, expect, it, vi } from 'vitest';
import { client, collection, json, server } from './support/account-server';
import { KEYS } from '../../../src/storage/keys';
import { newProfileStats } from '../../../src/profile/model';
import { settleGame } from '../../../src/profile/settle';
import type { Award } from '../../../src/profile/economy';

const identity = { accountId: 'a', csrfToken: 'csrf' };
async function linked(s: ReturnType<typeof server>) { const c = await client(s); await c.cloud.connect(identity); await c.cloud.select('local'); c.reboot(); await c.cloud.connect(identity); return c; }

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

describe('223 account collection controller', () => {
  it.each([['local', 1130, 1700], ['account', 1110, 1650]] as const)('997 two devices settle milestone rewards, resolve with %s and reload without double pay or item loss', async (choice, gold, xp) => {
    const s = server(), a = await client(s);
    await a.guest.saveStats('p', { ...newProfileStats(), xp: 1550, gold: 1000, goldEarned: 1000, rewardLevel: 4 });
    await a.cloud.connect(identity); await a.cloud.select('local'); a.reboot(); await a.cloud.connect(identity);
    const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.select('account'); b.reboot(); await b.cloud.connect(identity);
    await a.cloud.refresh();

    const settle = async (c: typeof a, base: Award) => {
      const { profiles, activeId } = await c.cloud.repo.loadProfiles(), p = profiles[0];
      const st = await c.cloud.repo.loadStats(p.id);
      const settled = settleGame(st, { kind: 'game', name: p.name, side: 0, base, result: {
        mode: '2p', level: 1, winner: 0, score: [15, 10], sets: [1, 0], maxDeficit: [0, 0],
        stats: { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] },
        playSeconds: 60, turbo: false, setsMode: 1,
      } }, { hour: 12, inventory: p.inventory });
      expect((await c.cloud.repo.saveStats(p.id, st)).ok).toBe(true);
      expect((await c.cloud.repo.saveProfiles(profiles, activeId)).ok).toBe(true);
      return settled;
    };
    // Both play against the same pre-milestone account, without seeing the other's settlement.
    expect((await settle(a, { gold: 10, xp: 100 })).view).toMatchObject({ levelGold: 100, levelItems: ['headband:gold'] });
    expect((await settle(b, { gold: 30, xp: 150 })).view).toMatchObject({ levelGold: 100, levelItems: ['headband:gold'] });
    await a.cloud.refresh(); await b.cloud.refresh();
    expect(b.cloud.view.status).toBe('conflict');
    await b.cloud.select(choice);
    expect(b.cloud.view.status).toBe('ready');

    for (const c of [a, b]) {
      c.reboot(); await c.cloud.connect(identity);
      expect(c.cloud.repo.scope).toBe('a');
      expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold, goldEarned: gold, xp, rewardLevel: 5 });
      const p = (await c.cloud.repo.loadProfiles()).profiles[0];
      expect(p.inventory.filter(id => id === 'headband:gold')).toEqual(['headband:gold']);
      const next = await settle(c, { gold: 10, xp: 100 });
      expect(next.view).not.toHaveProperty('levelGold');
      expect(next.view).not.toHaveProperty('levelItems');
    }
    // Equal subsequent settlements converge without adding either copy of the level payment.
    await a.cloud.refresh(); await b.cloud.refresh();
    for (const c of [a, b]) {
      c.reboot(); await c.cloud.connect(identity);
      expect(c.cloud.view.status).toBe('ready');
      expect(c.cloud.repo.state()?.dirty).toBe(false);
      expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold: gold + 10, goldEarned: gold + 10, xp: xp + 100, rewardLevel: 5 });
      expect((await c.cloud.repo.loadProfiles()).profiles[0].inventory.filter(id => id === 'headband:gold')).toEqual(['headband:gold']);
    }
  });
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
  it('817 idle polls send only the known revisions and keep the last collections while the server answers unchanged', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity); await c.cloud.select('account');
    c.reboot(); await c.cloud.connect(identity);
    const paths = () => s.log.map(l => l.path).filter(p => p.startsWith('/v3/account/saves') && !p.includes('/select'));
    expect(paths()[0]).toBe('/v3/account/saves'); // the first read is the full one
    const before = s.log.length;
    await c.cloud.refresh(); await c.cloud.refresh();
    expect(s.log.slice(before).map(l => l.path)).toEqual(Array(2).fill('/v3/account/saves/poll?account=2&device=2&linked=1'));
    expect(c.cloud.view.status).toBe('ready');
    expect(c.cloud.view.candidates.map(x => x.source)).toEqual(['local', 'device', 'account']);
  });
  it('817 a change on another device arrives through the poll as a full read', async () => {
    const s = server(); const a = await linked(s); const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.select('account'); b.reboot(); await b.cloud.connect(identity);
    await a.cloud.refresh(); // a holds the current revisions
    const profiles = await b.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'From B'; await b.cloud.repo.saveProfiles(profiles.profiles, 'p');
    await b.cloud.refresh();
    const before = s.log.length; await a.cloud.refresh();
    expect(s.log.slice(before).map(l => l.path)).toEqual([expect.stringContaining('/saves/poll?account=')]);
    expect((await a.cloud.repo.loadProfiles()).profiles[0].name).toBe('From B');
    await a.cloud.refresh();
    expect(s.log.at(-1)!.path).toContain('/saves/poll?account=3');
  });
  it('817 a hidden tab with nothing to push stops the idle poll, a visible tab continues, and resume polls at once', async () => {
    const s = server(); const c = await linked(s);
    c.setHidden(true);
    const n = c.delays.length;
    await c.cloud.refresh();
    expect(c.delays.slice(n)).toEqual([]); // no idle timer was armed
    c.cloud.resume(); expect(c.delays.at(-1)).toBe(0); // visible again: one poll right away
    c.setHidden(false);
    const before = s.log.length; c.timers.at(-1)!(); await vi.waitFor(() => expect(s.log.length).toBeGreaterThan(before));
    await vi.waitFor(() => expect(c.delays.at(-1)!).toBeGreaterThanOrEqual(10_000)); // and the idle poll is back
    const m = c.delays.length; c.cloud.resume(); expect(c.delays.length).toBe(m); // not paused: resume adds nothing
  });
  it('817 a hidden tab still pushes a pending local change', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.refresh(); c.setHidden(true);
    const p = await c.cloud.repo.loadProfiles(); p.profiles[0].name = 'Hidden edit'; await c.cloud.repo.saveProfiles(p.profiles, 'p');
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

describe('848 a tab without a session follows a scope change made by another tab', () => {
  async function staleGuestTab() {
    const s = server(); const c = await client(s);
    const guestTab = c.cloud; expect(guestTab.repo.scope).toBeNull();
    const signedInTab = c.reboot(); await signedInTab.connect(identity); await signedInTab.select('local');
    expect(signedInTab.repo.scope).toBe('a');
    c.onCollectionChanged.mockClear(); c.timers.length = 0;
    return { c, guestTab };
  }
  it('in the menu it reloads at once and refuses saves until then', async () => {
    const { c, guestTab } = await staleGuestTab();
    for (const fn of c.foreign) fn();
    await vi.waitFor(() => expect(c.onCollectionChanged).toHaveBeenCalledWith('scope'));
    expect(guestTab.repo.scope).toBe('a');
    expect(guestTab.view.status).toBe('paused');
  });
  it('in a match it does not reload, keeps refusing saves, and reloads once back in the menu', async () => {
    const { c, guestTab } = await staleGuestTab();
    c.setIdle(false);
    for (const fn of c.foreign) fn();
    await Promise.resolve(); await Promise.resolve();
    expect(c.onCollectionChanged).not.toHaveBeenCalled();
    const accountBefore = JSON.stringify(c.cloud.repo.root().accounts);
    expect((await guestTab.repo.saveProfiles((await guestTab.repo.loadProfiles()).profiles, 'p')).ok).toBe(false);
    expect(JSON.stringify(c.cloud.repo.root().accounts)).toBe(accountBefore);
    // Still in the match at the next poll: still no reload, and exactly one poll is pending.
    expect(c.timers).toHaveLength(1);
    c.timers.shift()!(); await Promise.resolve();
    expect(c.onCollectionChanged).not.toHaveBeenCalled();
    expect(c.timers).toHaveLength(1);
    c.setIdle(true); c.timers.shift()!();
    await vi.waitFor(() => expect(c.onCollectionChanged).toHaveBeenCalledWith('scope'));
  });
  it('ignores an account store write that did not change the scope', async () => {
    const c = await client(server()); c.onCollectionChanged.mockClear();
    for (const fn of c.foreign) fn();
    await Promise.resolve();
    expect(c.onCollectionChanged).not.toHaveBeenCalled();
  });
});
