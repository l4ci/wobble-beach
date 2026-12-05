import { describe, expect, it } from 'vitest';
import { guestDocKeys, guestHash, guestSaveKeys, isGuestKey } from '../../../src/storage/account-root';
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

describe('guest document keys', () => {
  it('treats a non-canonical streak key like bv.streak.07 as no guest document', () => {
    expect(isGuestKey('bv.streak.07')).toBe(false);
    expect(isGuestKey('bv.streak.7')).toBe(true);
    expect(isGuestKey('bv.stats.p1')).toBe(true);
    expect(isGuestKey('bv.stats.')).toBe(false);
  });
  it('captures canonical documents only, so every captured key can be uploaded', () => {
    const raw = guestSaveKeys(kvOf({ [KEYS.identities]: '[]', 'bv.streak.7': '{}', 'bv.streak.07': '{}', 'bv.stats.p1': '{}' }), () => 'g');
    expect(Object.keys(raw).sort()).toEqual([KEYS.identities, 'bv.stats.p1', 'bv.streak.7']);
  });
  it('lists stored documents, the stats of each profile and the streak of each level', () => {
    const keys = guestDocKeys(kvOf({ 'bv.stats.old': '{}', 'bv.streak.07': '{}', [KEYS.settings]: '{}' }), ['p1']);
    expect([...keys].sort()).toEqual(['bv.stats.old', 'bv.stats.p1', ...[...DIFF.keys()].map(KEYS.streak)].sort());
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
