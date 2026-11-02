import { describe, expect, it } from 'vitest';
import { itemById, normSkinRef } from '../../../src/data/items';
import { resolveSkin } from '../../../src/render/skins/registry';
import { normProfile } from '../../../src/storage/profile-codec';

// Eine Gültigkeitsregel (Katalog) für beide Eintrittspunkte: Profil-Codec und Renderer.
const FIXTURES: Array<{ name: string; skin: unknown; head: string; parts: string[] }> = [
  { name: 'Standard', skin: { id: 'bumps', parts: [] }, head: 'bumps', parts: [] },
  { name: 'bekannte Kopfform plain', skin: { id: 'plain', parts: [] }, head: 'plain', parts: [] },
  { name: 'unbekannte Kopfform und Teile', skin: { id: 'nope', parts: ['x', 'hat-of-doom'] }, head: 'bumps', parts: [] },
  { name: 'Teil als Kopfform', skin: { id: 'cap', parts: [] }, head: 'bumps', parts: [] },
  { name: 'Kopfform als Teil', skin: { id: 'bumps', parts: ['plain', 'cap'] }, head: 'bumps', parts: ['cap'] },
  { name: 'Reihenfolge, Varianten, Unbekanntes', skin: { id: 'bumps', parts: ['cap:rot', 'nope', 'lei', 'shorthair', 'walrus'] }, head: 'bumps', parts: ['cap:rot', 'lei', 'shorthair', 'walrus'] },
  { name: 'Augen neben Brille und Zubehör', skin: { id: 'plain', parts: ['cateyes:grün', 'sunglasses:rosa', 'cap', 'nope'] }, head: 'plain', parts: ['cateyes:grün', 'sunglasses:rosa', 'cap'] },
  { name: 'Augen sind keine Kopfform', skin: { id: 'sleepyeyes', parts: ['buttoneyes:lila'] }, head: 'bumps', parts: ['buttoneyes:lila'] },
];

describe('Skin-Gültigkeit: Codec und Renderer stimmen überein', () => {
  for (const f of FIXTURES) {
    it(f.name, () => {
      const stored = normProfile({ name: 'A', skin: f.skin }, () => 'x')!.skin;
      expect(stored).toEqual({ id: f.head, parts: f.parts });
      expect(normSkinRef(stored)).toEqual(stored);
      const drawn = resolveSkin(f.skin as never);
      expect(drawn.headShape.id).toBe(f.head);
      expect(drawn.parts.map((p) => p.id)).toEqual(f.parts.filter(id => itemById(id)?.slot !== 'eyes').map(id => id.split(':')[0]));
      const eyeItem = f.parts.find(id => itemById(id)?.slot === 'eyes');
      expect(drawn.eyes?.id).toBe(eyeItem?.split(':')[0]);
      if (eyeItem) expect(drawn.eyes?.tint).toEqual(itemById(eyeItem)?.tint);
      expect(resolveSkin(stored)).toEqual(drawn);
    });
  }
});
