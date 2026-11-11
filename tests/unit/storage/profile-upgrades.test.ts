import { describe, expect, it } from 'vitest';
import { isFutureProfileVersion, needsInventoryUpgrade, profilesToUpgrade } from '../../../src/storage/profile-upgrades';
import type { Profile } from '../../../src/config/types';

const profile = (id: string): Profile => ({ id }) as Profile;

describe('profile upgrades', () => {
  it('treats unversioned and version 1 documents as upgrade sources', () => {
    expect([undefined, 1, 2, 3, null, '1'].map(v => needsInventoryUpgrade({ ballEquipmentVersion: v }))).toEqual([true, true, false, false, false, false]);
    expect(needsInventoryUpgrade({})).toBe(true);
  });
  it('treats every version other than 1 and the current one as future', () => {
    expect([undefined, 1, 2, 3, 0, null, '2'].map(isFutureProfileVersion)).toEqual([false, false, false, true, true, true, true]);
  });
  it('selects only profiles whose stored document is a legacy record', () => {
    const raw = new Map<string, unknown>([['a', {}], ['b', { ballEquipmentVersion: 1 }], ['c', { ballEquipmentVersion: 2 }], ['d', 'text'], ['e', [1]], ['f', null]]);
    expect(profilesToUpgrade(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(profile), raw).map(p => p.id)).toEqual(['a', 'b']);
  });
});
