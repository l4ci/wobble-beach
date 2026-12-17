import { describe, expect, it } from 'vitest';
import { normalizeCollection, normalizeCurrentCollection, type AccountCollection } from '@wobble/shared';
import { holdsProfile, LIVE_PROFILE_DOC_SQL, liveProfiles, namedProfileIds, profileIdOf, statsProfileIds } from '../src/account-save-view';

// #2237: the one view of a stored account save. Each reader keeps the rule its former copy had.
const save = [
  { key: 'profile:a', body: { name: 'A' }, updatedAt: 1 },
  { key: 'stats:a', body: { gold: 5 }, updatedAt: 1 },
  { key: 'profile:gone', body: null, updatedAt: 2 },
  { key: 'stats:gone', body: null, updatedAt: 2 },
  { key: 'stats:orphan', body: { gold: 1 }, updatedAt: 3 },
  { key: 'streak:3', body: { n: 1 }, updatedAt: 3 },
  { key: 'profile:b', body: { name: 'B' }, updatedAt: 4 },
] as AccountCollection;

describe('account save view', () => {
  it('lists the live profiles in save order, without tombstones or stats-only ids', () => {
    expect(liveProfiles(save)).toEqual(['a', 'b']);
    expect(liveProfiles([])).toEqual([]);
  });

  it('holds exactly the live profiles', () => {
    for (const id of ['a', 'b']) expect(holdsProfile(save, id)).toBe(true);
    for (const id of ['gone', 'orphan', '3', 'c']) expect(holdsProfile(save, id)).toBe(false);
    expect(holdsProfile(undefined, 'a')).toBe(false);
  });

  it('lists every stats document, tombstones included', () => {
    expect(statsProfileIds(save)).toEqual(['a', 'gone', 'orphan']);
  });

  it('names the profile of a profile or stats key only', () => {
    expect(profileIdOf('profile:a')).toBe('a');
    expect(profileIdOf('stats:a:b')).toBe('a:b');
    for (const k of ['streak:3', 'profile:', 'stats', 'other:a', 7, null, undefined]) expect(profileIdOf(k)).toBeNull();
  });

  it('names every profile id of a body, repeats kept, skipping anything that is no document', () => {
    expect(namedProfileIds(save)).toEqual(['a', 'a', 'gone', 'gone', 'orphan', 'b']);
    expect(namedProfileIds([null, 'profile:x', [], { key: 5 }, { key: 'stats:y' }])).toEqual(['y']);
    for (const malformed of [null, undefined, 'profile:a', { key: 'profile:a' }, 3]) expect(namedProfileIds(malformed)).toEqual([]);
  });

  it('states the live-profile rule in SQL for a named jsonb document', () => {
    expect(LIVE_PROFILE_DOC_SQL('d')).toBe("d->>'key' LIKE 'profile:%' AND jsonb_typeof(d->'body') <> 'null'");
  });

  // TypeScript reads a missing `body` as live (`undefined !== null`), SQL as not live (`jsonb_typeof` of a missing key is NULL).
  // Both rules agree only because no such document can be stored: every write and every stored read is normalised first.
  it('never admits a document without a body, so the TypeScript and SQL rules cannot differ on it', () => {
    const bodyless = [{ key: 'profile:a', updatedAt: 1 }];
    expect(normalizeCurrentCollection(bodyless)).toBeNull();
    expect(normalizeCollection(bodyless)).toBeNull();
    expect(normalizeCollection([{ key: 'profile:a', body: undefined }])).toBeNull();
  });
});
