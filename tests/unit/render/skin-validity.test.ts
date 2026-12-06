import { describe, expect, it } from 'vitest';
import { itemById, normSkinRef } from '../../../src/data/items';
import { resolveSkin } from '../../../src/render/skins/registry';
import { normProfile } from '../../../src/storage/profile-codec';

// One validity rule (catalog) for both entry points: profile codec and renderer.
const FIXTURES: Array<{ name: string; skin: unknown; head: string; parts: string[] }> = [
  { name: 'default', skin: { id: 'bumps', parts: [] }, head: 'bumps', parts: [] },
  { name: 'known head shape plain', skin: { id: 'plain', parts: [] }, head: 'plain', parts: [] },
  { name: 'unknown head shape and parts', skin: { id: 'nope', parts: ['x', 'hat-of-doom'] }, head: 'bumps', parts: [] },
  { name: 'part as head shape', skin: { id: 'cap', parts: [] }, head: 'bumps', parts: [] },
  { name: 'head shape as part', skin: { id: 'bumps', parts: ['plain', 'cap'] }, head: 'bumps', parts: ['cap'] },
  { name: 'order, variants, unknowns', skin: { id: 'bumps', parts: ['cap:rot', 'nope', 'lei', 'shorthair', 'walrus'] }, head: 'bumps', parts: ['cap:rot', 'lei', 'shorthair', 'walrus'] },
  { name: 'eyes next to glasses and accessories', skin: { id: 'plain', parts: ['cateyes:grün', 'sunglasses:rosa', 'cap', 'nope'] }, head: 'plain', parts: ['cateyes:grün', 'sunglasses:rosa', 'cap'] },
  { name: 'eyes are not a head shape', skin: { id: 'sleepyeyes', parts: ['buttoneyes:lila'] }, head: 'bumps', parts: ['buttoneyes:lila'] },
];

describe('skin validity: codec and renderer agree', () => {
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
