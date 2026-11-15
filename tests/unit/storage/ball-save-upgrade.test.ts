import { describe, expect, it } from 'vitest';
import { decodeProfiles, encodeProfiles, normProfile, splitNestedProfiles } from '../../../src/storage/profile-codec';
import { fromDocs, toDocs, validateDoc } from '../../../src/storage/sync-docs';
import { normalizeCollection } from '../../../src/storage/account-protocol';
import { KvRepository } from '../../../src/storage/kv-repository';
import { SyncingRepository, TransportError } from '../../../src/storage/syncing-repository';
import type { SyncDoc } from '../../../packages/shared/src/protocol';

const legacy = { id: 'p', name: 'Player', ball: 0, inventory: ['bumps', 'cap'] };
const current = { ...legacy, ballEquipmentVersion: 1, ball: 'ball:swirl', inventory: ['bumps', 'ball:logo', 'cap', 'ball:white', 'ball:swirl'] };
const doc = (body: unknown, updatedAt = 7): SyncDoc => ({ key: 'profile:p', body, updatedAt });

describe('273 ball save upgrade', () => {
  it('grants only the selected historical ball and remains idempotent through every profile source', () => {
    const p = normProfile(legacy, () => 'new')!;
    expect(p).toMatchObject({ ballEquipmentVersion: 2, ball: 'ball:white' });
    expect(p.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'cap', 'ball:white']);
    expect(normProfile(p, () => 'new')).toEqual(p);
    expect(decodeProfiles(encodeProfiles([p]), 'p', () => 'new').profiles).toEqual([p]);
    expect(splitNestedProfiles(JSON.stringify([legacy]), null, () => 'new').profiles).toEqual([p]);
    expect(splitNestedProfiles(null, JSON.stringify(legacy), () => 'new').profiles).toEqual([p]);
  });
  it.each([
    [0, 'ball:white'], [1, 'ball:swirl'], [2, 'ball:beach'], [3, 'ball:panels'], [4, 'ball:leather'],
    [5, 'ball:sunset'], [6, 'ball:football'], [7, 'ball:basketball'], [8, 'ball:tennis'], [9, 'ball:watermelon'],
    [10, 'ball:rainbow'], [11, 'ball:earth'], [12, 'ball:smiley'], [13, 'ball:donut'], [14, 'ball:logo'],
  ])('keeps historical renderer index %i as stable ID %s', (ball, expected) => {
    const p = normProfile({ ...legacy, ball }, () => 'new')!;
    expect(p.ball).toBe(expected);
    expect(p.inventory.filter(id => id.startsWith('ball:'))).toEqual(expected === 'ball:logo' ? ['ball:logo'] : ['ball:logo', expected]);
  });
  it.each(['random', undefined, null, -1, 19, 0.5, '0', {}, false])('does not grant malformed/Random historical selection %j', ball => {
    const p = normProfile({ ...legacy, ball }, () => 'new')!;
    expect(p.ball).toBe('ball:logo');
    expect(p.inventory.filter(id => id.startsWith('ball:'))).toEqual(['ball:logo']);
  });
  it('does not grant current unowned equipment, and deduplicates known ownership', () => {
    const p = normProfile({ ...current, inventory: ['ball:white', 'ball:white', 'ball:unknown'] }, () => 'new')!;
    expect(p.ball).toBe('ball:logo');
    expect(p.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'ball:white']);
  });
  it('fails closed for future schemas and never uploads their downgraded profiles', () => {
    const future = { ...current, ballEquipmentVersion: 3 };
    expect(normProfile(future, () => 'new')).toBeNull();
    expect(validateDoc(doc(future))).toBeNull();
    expect(normalizeCollection([doc(future)])).toBeNull();
    expect(toDocs({ 'bv.identities': JSON.stringify([future]) }, 10)).toEqual([]);
  });
  it('retains unsupported local source bytes when a caller tries to save its empty decoded list', async () => {
    const raw = JSON.stringify([{ ...current, ballEquipmentVersion: 3 }]);
    const values = new Map([['bv.identities', raw]]);
    const repo = new KvRepository({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } }, () => 'new');
    const loaded = await repo.loadProfiles();
    expect(await repo.saveProfiles(loaded.profiles, loaded.activeId)).toEqual({ ok: false, reason: 'local' });
    expect(values.get('bv.identities')).toBe(raw);
  });
  it('preserves purchased equipment, ownership and currency through local, sync and account projections', () => {
    const local = { 'bv.identities': JSON.stringify([current]), 'bv.stats.p': '{"gold":250,"goldEarned":250}' };
    const docs = toDocs(local, 11);
    const restored = fromDocs(docs);
    const collection = normalizeCollection(docs)!;
    const account = fromDocs(collection);
    for (const snapshot of [restored, account]) {
      const p = decodeProfiles(snapshot['bv.identities'], 'p', () => 'new').profiles[0];
      expect(p).toMatchObject({ ball: 'ball:swirl', ballEquipmentVersion: 2 });
      expect(p.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'cap', 'ball:white', 'ball:swirl']);
      expect(JSON.parse(snapshot['bv.stats.p']).gold).toBe(250);
    }
  });
  it('reprojects a seeded pending legacy profile without discarding its outbox or cursor', async () => {
    const values = new Map<string, string>([
      ['bv.identities', JSON.stringify([legacy])],
      ['bv.sync', JSON.stringify({ seeded: true, cursor: 19, keys: ['profile:p', 'stats:p'], stamps: { 'profile:p': { t: 7, h: 'pre-upgrade', pending: true, prev: 6 } } })],
    ]);
    const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
    const repo = new SyncingRepository(new KvRepository(kv, () => 'new'), kv, { pull: async () => ({ docs: [], cursor: 19 }), push: async () => ({ accepted: [], rejected: [], invalid: [] }) }, { clock: () => 20, schedule: () => {} });
    await repo.loadProfiles();
    expect(JSON.parse(values.get('bv.identities')!)[0]).toMatchObject({ ballEquipmentVersion: 2, ball: 'ball:white' });
    const outbox = JSON.parse(values.get('bv.sync')!);
    expect(outbox.cursor).toBe(19);
    expect(outbox.seeded).toBe(true);
    expect(outbox.keys).toEqual(expect.arrayContaining(['profile:p', 'stats:p']));
    expect(outbox.stamps['profile:p'].t).toBeGreaterThan(7);
  });
  it.each([404, 426])('keeps pending saves, device token and cursor when cloud is unsupported (%i)', async status => {
    const values = new Map<string, string>([
      ['bv.identities', JSON.stringify([legacy])], ['bv.sync.token', 'retained'],
      ['bv.sync', JSON.stringify({ seeded: true, cursor: 19, keys: ['profile:p'], stamps: { 'profile:p': { t: 7, h: 'old' } } })],
    ]);
    const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
    const repo = new SyncingRepository(new KvRepository(kv, () => 'new'), kv, {
      pull: async () => { throw new TransportError('upgrade required', status); },
      push: async () => { throw new TransportError('upgrade required', status); },
    }, { clock: () => 20, schedule: () => {} });
    await repo.start();
    const state = JSON.parse(values.get('bv.sync')!);
    expect(state.cursor).toBe(19);
    expect(state.keys).toContain('profile:p');
    expect(values.get('bv.sync.token')).toBe('retained');
    expect((await repo.loadProfiles()).profiles[0]).toMatchObject({ ball: 'ball:white', ballEquipmentVersion: 2 });
  });
});
