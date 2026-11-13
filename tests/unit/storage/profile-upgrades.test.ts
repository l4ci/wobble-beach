import { describe, expect, it } from 'vitest';
import { isFutureProfileVersion, needsInventoryUpgrade, profilesToUpgrade, upgradeProfileEquipment } from '../../../src/storage/profile-upgrades';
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
  it('preserves legacy head ownership before normalising hair, without mutating the source', () => {
    const source = Object.freeze({
      ball: 1, color: 'Gold', stats: Object.freeze({ gold: 250 }),
      skin: Object.freeze({ id: 'plain', parts: Object.freeze(['shorthair']) }),
    });
    const before = structuredClone(source);
    const equipment = upgradeProfileEquipment(source);
    expect(equipment).toEqual({
      color: 'Gold', ball: 'ball:swirl', ballEquipmentVersion: 2,
      skin: { id: 'bumps', parts: ['shorthair'] },
      inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain', 'shorthair', 'ball:swirl', 'color:Gold'],
    });
    expect(source).toEqual(before);
    expect(upgradeProfileEquipment(equipment!)).toEqual(equipment);
  });
  it('refuses unsupported equipment formats before reading other equipment fields', () => {
    expect(upgradeProfileEquipment({ ballEquipmentVersion: 3, get skin() { throw new Error('must stay unread'); } })).toBeNull();
  });
});
