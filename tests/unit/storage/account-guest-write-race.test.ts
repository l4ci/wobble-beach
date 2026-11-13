import { expect, it } from 'vitest';
import { AccountRepository } from '../../../src/storage/account-repository';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import { SyncingRepository } from '../../../src/storage/syncing-repository';
import { newProfileStats } from '../../../src/profile/model';

function fixture(sync: boolean) {
  const data = new Map<string, string>();
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); }, keys: () => [...data.keys()] };
  let tail = Promise.resolve();
  const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
    const next = tail.then(run); tail = next.then(() => {}, () => {}); return next;
  };
  const local = new KvRepository(kv, () => 'id', sync ? undefined : exclusive);
  const guest = sync ? new SyncingRepository(local, kv, { push: async () => { throw new Error('offline'); }, pull: async () => ({ docs: [], cursor: 0 }) }, { exclusive, clock: () => 1, schedule() {} }) : local;
  const make = () => new AccountRepository({ guest, kv, exclusive, genId: () => 'id', onWrite() {} });
  return { guest, make, exclusive };
}

for (const sync of [false, true]) {
  it(`commits a guest write before selection and retains guest last-writer-wins (${sync ? 'sync' : 'local'})`, async () => {
    const f = fixture(sync);
    await f.guest.saveStats('p', { ...newProfileStats(), games: 1 });
    const writer = f.make(), staleWriter = f.make(), selector = f.make();
    const capture = await selector.capture();
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const hold = f.exclusive(async () => { entered(); await blocked; });
    await ready;
    const save = writer.saveStats('p', { ...newProfileStats(), games: 2 });
    // SyncingRepository queues acquisition on its per-instance promise chain.
    await Promise.resolve();
    const stage = selector.stageSelection('account', capture, []);
    release(); await hold;
    expect(await save).toEqual({ ok: true });
    expect(await stage).toBe(false);
    expect((await f.guest.loadStats('p')).games).toBe(2);
    expect(await staleWriter.saveStats('p', { ...newProfileStats(), games: 3 })).toEqual({ ok: true });
    expect((await f.guest.loadStats('p')).games).toBe(3);
    const latest = await selector.capture();
    expect(await selector.stageSelection('account', latest, [])).toBe('created');
    expect((await selector.loadStats('p')).games).toBe(3);
  });

  it(`does not apply a queued guest write after selection wins (${sync ? 'sync' : 'local'})`, async () => {
    const f = fixture(sync);
    await f.guest.saveStats('p', { ...newProfileStats(), games: 1 });
    const writer = f.make(), selector = f.make(), capture = await selector.capture();
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const hold = f.exclusive(async () => { entered(); await blocked; });
    await ready;
    const stage = selector.stageSelection('account', capture, []);
    const save = writer.saveStats('p', { ...newProfileStats(), games: 2 });
    release(); await hold;
    expect(await stage).toBe('created');
    expect(await save).toEqual({ ok: false, reason: 'local' });
    expect((await f.guest.loadStats('p')).games).toBe(1);
    expect((await selector.loadStats('p')).games).toBe(1);
  });
}

it('runs profile and marked stats operations in one browser lock', async () => {
  const data = new Map<string, string>(); let acquisitions = 0, held = false;
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
  const exclusive = async <T>(run: () => Promise<T>): Promise<T> => {
    expect(held).toBe(false); acquisitions++; held = true;
    try { return await run(); } finally { held = false; }
  };
  const local = new KvRepository(kv, () => 'id');
  const sync = new SyncingRepository(local, kv, { push: async () => { throw new Error('offline'); }, pull: async () => ({ docs: [], cursor: 0 }) }, { exclusive, clock: () => 1, schedule() {} });
  await sync.withWriteLock(async writer => {
    expect(await writer.loadProfiles()).toEqual({ profiles: [], activeId: null });
    expect(await writer.saveProfiles([], null)).toEqual({ ok: true });
    expect(await writer.saveStats('p', { ...newProfileStats(), games: 2 })).toEqual({ ok: true });
  });
  expect(acquisitions).toBe(1);
  expect((await sync.loadStats('p')).games).toBe(2);
});
