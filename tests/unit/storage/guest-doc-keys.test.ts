import { describe, expect, it } from 'vitest';
import { guestHash, isGuestKey } from '../../../src/storage/account-data';
import { AccountRepository } from '../../../src/storage/account-repository';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { hash } from '../../../src/storage/sync-core';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { AccountCollection } from '@wobble/shared/protocol';
import { KEYS } from '../../../src/storage/keys';
import { DIFF } from '../../../src/config/difficulty';

/** #2010: one guest-key rule (`parseLocalKey`) and one cyrb53 core behind both persisted hash formats. */
function kvOf(entries: Record<string, string>): KeyValueStore {
  const data = new Map(Object.entries(entries));
  return { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); }, keys: () => [...data.keys()] };
}
const owner = (kv: KeyValueStore) => new AccountRepository({ kv, guest: new MemoryRepository(() => 'g', kv), exclusive: fn => fn(), genId: () => 'g', onWrite() {} });

describe('guest document keys through account storage', () => {
  it('treats a non-canonical streak key like bv.streak.07 as no guest document', () => {
    expect(isGuestKey('bv.streak.07')).toBe(false);
    expect(isGuestKey('bv.streak.7')).toBe(true);
    expect(isGuestKey('bv.stats.p1')).toBe(true);
    expect(isGuestKey('bv.stats.')).toBe(false);
  });
  it('stages canonical documents only, so every captured key can be uploaded', async () => {
    const kv = kvOf({ [KEYS.identities]: '[]', 'bv.streak.7': '{}', 'bv.streak.07': '{}', 'bv.stats.p1': '{}' });
    const repo = owner(kv), capture = await repo.capture();
    expect(await repo.stageSelection('a', capture, null)).toBe('created');
    expect(Object.keys(repo.pendingSelection()!.guest!).sort()).toEqual([KEYS.identities, 'bv.stats.p1', 'bv.streak.7']);
  });
  it.each([false, true])('removes profile stats and level streaks on handover (key enumeration: %s)', async enumerate => {
    const raw = { [KEYS.identities]: JSON.stringify([{ id: 'p1', name: 'Guest', color: 'Orange' }]),
      [KEYS.stats('p1')]: '{}', 'bv.streak.07': '{}',
      ...Object.fromEntries([...DIFF.keys()].map(level => [KEYS.streak(level), '{"cur":1,"best":1}'])),
      ...(enumerate ? { 'bv.stats.old': '{}' } : {}),
    };
    const kv = kvOf(raw); if (!enumerate) delete kv.keys;
    const repo = owner(kv);
    expect(await repo.initializeInputs({ hasFine: true, hasCoarse: false, hasTilt: false })).toEqual({ ok: true });
    const capture = await repo.capture(), settings = kv.get(KEYS.settings);
    expect(await repo.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 'account', capture, transferPreferences: true, dropGuest: true })).toBe(true);
    expect(kv.get(KEYS.identities)).toBe('[]');
    for (const key of Object.keys(raw)) if (key !== KEYS.identities && key !== 'bv.streak.07') expect(kv.get(key), key).toBeNull();
    expect(kv.get('bv.streak.07')).toBe('{}'); expect(kv.get(KEYS.settings)).toBe(settings);
    expect(repo.state()?.collection).toEqual(capture.collection);
  });
});

describe('cyrb53 hash formats', () => {
  it('keeps the persisted guestHash format, so existing guest baselines still match', () => {
    expect(guestHash([])).toBe('2:1mjsfpb3rfi');
    expect(guestHash([{ key: 'stats:p1', body: { wins: 3 }, updatedAt: 0 }] as unknown as AccountCollection)).toBe('52:117mqmj0bbi');
  });
  it('keeps the persisted proof hash format', () => {
    expect(hash({ a: 1 })).toBe('1034b77cc1d846');
    expect(hash(null)).toBe('15e0da69fcb93a');
  });
});
