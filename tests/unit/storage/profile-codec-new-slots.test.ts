import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import { equip, equippedIn } from '../../../src/profile/inventory';
import { itemById } from '../../../src/data/items';
import type { Profile } from '../../../src/config/types';

import { decodeProfiles, encodeProfiles, normProfile } from '../../../src/storage/profile-codec';

describe('profile codec: Slots hair und mouth', () => {
  it('Skin mit Teilen in den neuen Slots übersteht Speichern und Laden', () => {
    const p = normProfile({ name: 'A', skin: { id: 'bumps', parts: ['shorthair', 'cap:rot', 'walrus'] } }, () => 'x')!;
    expect(p.skin.parts).toEqual(['shorthair', 'cap:rot', 'walrus']);
    const back = decodeProfiles(encodeProfiles([p]), p.id, () => 'y').profiles[0];
    expect(back.skin).toEqual(p.skin);
  });
  it('Alter Skin ohne die neuen Slots lädt unverändert', () => {
    const p = normProfile({ name: 'A', skin: { id: 'bumps', parts: ['cap:rot'] } }, () => 'x')!;
    expect(p.skin).toEqual({ id: 'bumps', parts: ['cap:rot'] });
  });
});

// Captured with the original catalogue before #235; do not regenerate from the new slots.
const before = JSON.parse(readFileSync(new URL('../../fixtures/neck-body-before.json', import.meta.url), 'utf8'));

describe('profile codec: Hals/Körper ohne Speichermigration', () => {
  const original: Profile[] = JSON.parse(before.profiles);
  it.each(original)('behält alte Ausrüstung, Besitz und Gold: $id', old => {
    const { id } = old;
    const decoded = decodeProfiles(before.profiles, id, () => 'unused');
    const profile = decoded.profiles.find(p => p.id === id)!;
    expect(profile.skin).toEqual(old.skin);
    expect(profile.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', ...old.inventory.filter(id => id !== 'bumps')]);
    const slot = itemById(id)!.slot;
    expect(equippedIn(profile.skin, slot)).toBe(id);
    expect(equip(profile, id)).toEqual(old.skin);
    expect(JSON.parse(encodeProfiles(decoded.profiles))).toEqual(original.map(p => ({ ...p, ball: 'ball:logo', ballEquipmentVersion: 2, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', ...p.inventory.filter(id => id !== 'bumps')] }))); // frozen source used Random
    // Keep the captured old save frozen; the new watching counter defaults to zero.
    // Stats now clamp gold to lifetime earnings, so the frozen capture is seeded with a matching goldEarned.
    const stats = JSON.stringify({ ...JSON.parse(before.stats), goldEarned: 713 });
    expect(JSON.parse(encodeStats(decodeStats(stats)))).toEqual({ ...JSON.parse(stats), botWatchSeconds: 0 });
    expect(decodeStats(stats).gold).toBe(713);
    expect('careerStep' in decodeStats(stats)).toBe(false);   // #1725: the career step stays absent until the first career win
  });
  it('leitet auch bei Profilen ohne Inventarliste den Besitz aus alten IDs ab', () => {
    for (const old of original) {
      const { inventory: _inventory, ...legacy } = old;
      const p = normProfile(legacy, () => 'unused')!;
      expect(p.skin).toEqual(old.skin);
      expect(p.inventory).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', ...old.skin.parts]);
    }
  });
});
