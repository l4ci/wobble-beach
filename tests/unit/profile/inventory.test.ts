import { describe, expect, it } from 'vitest';
import { buy, buyStatus } from '../../../src/profile/shop';
import { FREE_ITEMS } from '../../../src/data/items';
import { newProfileStats } from '../../../src/profile/model';
import { equip, equipBall, equipSet, equippedIn, unequip, wearItem, wearSet, withItem, wornIn } from '../../../src/profile/inventory';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import type { Profile } from '../../../src/config/types';
import { categoryOfSlot, slotsInCategory } from '../../../src/profile/categories';

const p = (skin: { id: string; parts: string[] }, inventory: string[]) => ({ skin, inventory });
const OWNED = ['bumps', 'plain', 'cap', 'cap:rot', 'headband', 'sunglasses', 'lei'];

describe('equip', () => {
  it.each(['cap:gold', 'wizard:gold', 'crown:gold'])('keeps and equips an old guest reward %s through save reload (#2324)', id => {
    const profile: Profile = { id: 'guest', name: 'Guest', color: 'Orange', device: 'auto', country: 'DE',
      ball: 'ball:logo', ballEquipmentVersion: 2, inventory: [...FREE_ITEMS, id], skin: { id: 'bumps', parts: [id] } };
    const reloaded = decodeProfiles(encodeProfiles([profile]), profile.id, () => 'unused').profiles[0]!;
    expect(reloaded).toEqual(profile);
    expect(equip(reloaded, id)).toEqual({ id: 'bumps', parts: [id] });
  });

  it('puts an owned part into a free slot', () => {
    expect(equip(p({ id: 'bumps', parts: [] }, OWNED), 'cap')).toEqual({ id: 'bumps', parts: ['cap'] });
  });
  it('replaces the item in the same slot (cap → cap:rot, headband → cap)', () => {
    expect(equip(p({ id: 'bumps', parts: ['cap'] }, OWNED), 'cap:rot').parts).toEqual(['cap:rot']);
    expect(equip(p({ id: 'bumps', parts: ['headband', 'lei'] }, OWNED), 'cap').parts).toEqual(['lei', 'cap']);
  });
  it('throws on an item that is not owned', () => {
    expect(() => equip(p({ id: 'bumps', parts: [] }, ['bumps']), 'cap')).toThrow('not owned');
  });
  it('throws on an unknown ID', () => {
    expect(() => equip(p({ id: 'bumps', parts: [] }, ['hat-of-doom']), 'hat-of-doom')).toThrow('not owned');
  });
  it('a head shape replaces skin.id and keeps the parts', () => {
    expect(equip(p({ id: 'bumps', parts: ['cap'] }, OWNED), 'plain')).toEqual({ id: 'plain', parts: ['cap'] });
  });
  it('does not mutate the profile', () => {
    const prof = p({ id: 'bumps', parts: ['cap'] }, OWNED);
    equip(prof, 'headband');
    expect(prof.skin).toEqual({ id: 'bumps', parts: ['cap'] });
  });
});

describe('unequip', () => {
  it('removes the part in the slot', () => {
    expect(unequip(p({ id: 'bumps', parts: ['cap:rot', 'lei'] }, OWNED), 'head-top')).toEqual({ id: 'bumps', parts: ['lei'] });
  });
  it('is a no-op on an empty slot', () => {
    expect(unequip(p({ id: 'bumps', parts: ['lei'] }, OWNED), 'eye-line').parts).toEqual(['lei']);
  });
  it('a head shape falls back to the free default', () => {
    expect(unequip(p({ id: 'plain', parts: ['cap'] }, OWNED), 'headShape')).toEqual({ id: 'bumps', parts: ['cap'] });
  });
});

describe('equippedIn', () => {
  it('returns the worn ID per slot or null', () => {
    const s = { id: 'plain', parts: ['cap:rot'] };
    expect(equippedIn(s, 'headShape')).toBe('plain');
    expect(equippedIn(s, 'head-top')).toBe('cap:rot');
    expect(equippedIn(s, 'neck')).toBeNull();
  });
});

describe('wornIn', () => {
  it('counts the head shape as worn without hair', () => {
    expect(wornIn({ id: 'spiky', parts: ['cap'] }, 'headShape')).toBe('spiky');
    expect(wornIn({ id: 'bumps', parts: [] }, 'headShape')).toBe('bumps');
    expect(wornIn({ id: 'spiky', parts: ['cap'] }, 'hair')).toBeNull();
  });
  it('counts no head shape as worn while hair is worn; hair and other slots stay worn', () => {
    const skin = { id: 'bumps', parts: ['shorthair', 'cap'] };
    expect(wornIn(skin, 'headShape')).toBeNull();
    expect(wornIn(skin, 'hair')).toBe('shorthair');
    expect(wornIn(skin, 'head-top')).toBe('cap');
    expect(wornIn(skin, 'neck')).toBeNull();
  });
});

describe('cosmetic categories', () => {
  it('lists head shapes under hair, every other slot under its own name', () => {
    expect(categoryOfSlot('headShape')).toBe('hair');
    expect(categoryOfSlot('hair')).toBe('hair');
    expect(categoryOfSlot('neck')).toBe('neck');
  });
  it('hair lists head shapes first, then hair styles; ball and colour list no slot', () => {
    expect(slotsInCategory('hair')).toEqual(['headShape', 'hair']);
    expect(slotsInCategory('eye-line')).toEqual(['eye-line']);
    expect(slotsInCategory('ball')).toEqual([]);
    expect(slotsInCategory('color')).toEqual([]);
  });
});

describe('withItem', () => {
  it('eyes and glasses replace only their own slot and can be removed independently', () => {
    const skin = { id: 'bumps', parts: ['cap', 'sunglasses'] };
    const eyes = withItem(skin, 'roundeyes:blau');
    expect(eyes.parts).toEqual(['cap', 'sunglasses', 'roundeyes:blau']);
    const changed = withItem(eyes, 'roundeyes:grün');
    expect(changed.parts).toEqual(['cap', 'sunglasses', 'roundeyes:grün']);
    const glasses = withItem(changed, 'sunglasses:rosa');
    expect(glasses.parts).toEqual(['cap', 'roundeyes:grün', 'sunglasses:rosa']);
    expect(unequip({ skin: glasses }, 'eyes').parts).toEqual(['cap', 'sunglasses:rosa']);
    expect(unequip({ skin: glasses }, 'eye-line').parts).toEqual(['cap', 'roundeyes:grün']);
  });
  it('wears lei and belt together and replaces only the belt', () => {
    const lei = withItem({ id: 'bumps', parts: [] }, 'lei');
    const both = withItem(lei, 'leatherbelt');
    expect(both.parts).toEqual(['lei', 'leatherbelt']);
    expect(withItem(both, 'piratebelt:blau').parts).toEqual(['lei', 'piratebelt:blau']);
  });
  it('replaces only the slot and does not check ownership', () => {
    expect(withItem({ id: 'bumps', parts: ['lei', 'cap'] }, 'cap:rot')).toEqual({ id: 'bumps', parts: ['lei', 'cap:rot'] });
    expect(withItem({ id: 'bumps', parts: ['cap'] }, 'plain')).toEqual({ id: 'plain', parts: ['cap'] });
  });
  it('does not mutate the skin', () => {
    const skin = { id: 'bumps', parts: ['cap'] };
    withItem(skin, 'headband');
    expect(skin).toEqual({ id: 'bumps', parts: ['cap'] });
  });
  it('throws on an unknown ID; equip still checks ownership', () => {
    expect(() => withItem({ id: 'bumps', parts: [] }, 'hat-of-doom')).toThrow('unknown item');
    expect(() => equip(p({ id: 'bumps', parts: [] }, ['bumps']), 'cap')).toThrow('not owned');
  });
});


describe('equipBall', () => {
  it('requires owned catalogue equipment and never mutates the inventory or player skin', () => {
    const profile = { ...p({ id: 'bumps', parts: ['cap'] }, ['bumps', 'cap', 'ball:logo', 'ball:white']), ball: 'ball:logo' };
    const before = structuredClone(profile);
    expect(equipBall(profile, 'ball:white')).toBe('ball:white');
    expect(profile).toEqual(before);
    for (const id of ['ball:donut', 'random', 'cap', 'ball:unknown']) expect(() => equipBall(profile, id)).toThrow('not owned');
    expect(() => withItem(profile.skin, 'ball:white')).toThrow('unknown item');
  });
});

describe('hair or head shape (exclusive)', () => {
  it('hair puts the default head under itself', () => {
    expect(withItem({ id: 'spiky', parts: [] }, 'shorthair')).toEqual({ id: 'bumps', parts: ['shorthair'] });
    expect(withItem({ id: 'plain', parts: ['cap'] }, 'shorthair:rot')).toEqual({ id: 'bumps', parts: ['cap', 'shorthair:rot'] });
  });
  it('hair on the default head stays; changing hair replaces only the hair', () => {
    expect(withItem({ id: 'bumps', parts: ['shorthair'] }, 'curls')).toEqual({ id: 'bumps', parts: ['curls'] });
  });
  it('every head shape removes the hair, the default head too; other parts stay', () => {
    expect(withItem({ id: 'bumps', parts: ['cap', 'shorthair'] }, 'spiky')).toEqual({ id: 'spiky', parts: ['cap'] });
    expect(withItem({ id: 'bumps', parts: ['shorthair:rot'] }, 'bumps')).toEqual({ id: 'bumps', parts: [] });
  });
  it('taking off hair leaves the default head', () => {
    expect(unequip(p({ id: 'bumps', parts: ['shorthair', 'cap'] }, OWNED), 'hair')).toEqual({ id: 'bumps', parts: ['cap'] });
  });
});

describe('level items', () => {
  it('equip refuses a level item that is not owned and allows it once owned', () => {
    expect(() => equip(p({ id: 'bumps', parts: [] }, OWNED), 'crown:gold')).toThrow('not owned');
    expect(equip(p({ id: 'bumps', parts: [] }, [...OWNED, 'crown:gold']), 'crown:gold')).toEqual({ id: 'bumps', parts: ['crown:gold'] });
  });
  it('a level item cannot be bought, however much gold there is', () => {
    const st = { ...newProfileStats(), gold: 99999 }, prof = { skin: { id: 'bumps', parts: [] }, inventory: [...OWNED] } as never;
    expect(buyStatus(prof, st, 'crown:gold')).toEqual({ kind: 'level', level: 35 });
    expect(() => buy(prof, st, 'crown:gold')).toThrow();
  });
});

describe('equipSet (#1282, #1974)', () => {
  const worn = { id: 'spiky', parts: ['cap', 'roundeyes', 'sunglasses', 'lei', 'tutu'] };
  it('resets every slot the set does not cover: a set without eyes over a skin with eyes', () => {
    const skin = equipSet(p(worn, ['spiky', 'cap', 'roundeyes', 'sunglasses', 'lei', 'tutu', 'santahat', 'santabeard', 'santaoutfit']), 'santa').skin;
    expect(skin).toEqual({ id: 'bumps', parts: ['santahat', 'santabeard', 'santaoutfit'] });
    expect(equippedIn(skin, 'eyes')).toBeNull();
    expect(equippedIn(skin, 'eye-line')).toBeNull();
  });
  it('wears only the owned parts of a partly owned set; the missing part leaves its slot at the default, not the old item', () => {
    const skin = equipSet(p(worn, ['bumps', 'cap', 'tutu', 'santahat', 'santabeard']), 'santa').skin;
    expect(skin).toEqual({ id: 'bumps', parts: ['santahat', 'santabeard'] });
    expect(equippedIn(skin, 'body')).toBeNull();   // the outfit is not owned; the old tutu is gone too
  });
  it('puts the set on the default head, without the worn hair', () => {
    expect(equipSet(p({ id: 'bumps', parts: ['curls'] }, ['bumps', 'curls', 'elfhat', 'elfoutfit']), 'elf').skin)
      .toEqual({ id: 'bumps', parts: ['elfhat', 'elfoutfit'] });
  });
  it('resets the skin when no part is owned, and never mutates the profile', () => {
    const profile = p({ id: 'bumps', parts: ['cap'] }, ['bumps', 'cap']);
    expect(equipSet(profile, 'santa').skin).toEqual({ id: 'bumps', parts: [] });
    equipSet(p(profile.skin, [...profile.inventory, 'santahat']), 'santa');
    expect(profile.skin).toEqual({ id: 'bumps', parts: ['cap'] });
  });
  it('keeps hand changes after the set: one slot changes, the rest of the set stays', () => {
    const skin = equipSet(p(worn, ['santahat', 'santabeard', 'santaoutfit']), 'santa').skin;
    expect(withItem(skin, 'sunglasses')).toEqual({ id: 'bumps', parts: ['santahat', 'santabeard', 'santaoutfit', 'sunglasses'] });
    expect(withItem(skin, 'cap')).toEqual({ id: 'bumps', parts: ['santabeard', 'santaoutfit', 'cap'] });
    expect(unequip({ skin }, 'mouth')).toEqual({ id: 'bumps', parts: ['santahat', 'santaoutfit'] });
  });
  it('wears the colour the set names (#1686 ruling 6): the red cap for the Lifeguard, never another owned cap', () => {
    const skin = equipSet(p(worn, ['bumps', 'cap', 'cap:gelb', 'cap:rot', 'lifeguardswimsuit', 'whistle']), 'lifeguard').skin;
    expect(equippedIn(skin, 'head-top')).toBe('cap:rot');
    expect(equippedIn(skin, 'body')).toBe('lifeguardswimsuit');
    const other = equipSet(p({ id: 'bumps', parts: [] }, ['bumps', 'cap:gelb', 'whistle']), 'lifeguard').skin;
    expect(other.parts).not.toContain('cap:gelb');
  });
  it('throws on an unknown set', () => {
    expect(() => equipSet(p(worn, ['bumps']), 'nosuchset')).toThrow('unknown set');
  });
});

it('wears the set colour and ball only when owned, leaving other choices and the input untouched', () => {
  const skin = { id: 'bumps', parts: ['sunglasses', 'lei'] };
  const parts = ['carrotnose', 'charcoaleyes', 'bobblebeanie'];
  const bare = { id: 'bumps', parts: [] };
  const profile = p(skin, [...parts, 'color:Schneemann', 'ball:snowball']);
  expect(equipSet(profile, 'snowman')).toEqual({ skin: { id: 'bumps', parts }, color: 'Schneemann', ball: 'ball:snowball' });
  expect(equipSet(p(skin, ['color:Schneemann']), 'snowman')).toEqual({ skin: bare, color: 'Schneemann' });
  expect(equipSet(p(skin, ['ball:snowball']), 'snowman')).toEqual({ skin: bare, ball: 'ball:snowball' });
  expect(equipSet(p(skin, [...parts]), 'snowman')).toEqual({ skin: { id: 'bumps', parts } });
  expect(profile.skin).toBe(skin);
});

describe('wearItem and wearSet (#2784)', () => {
  const profile = (over: Partial<Profile> = {}): Profile => ({ id: 'a', name: 'Ada', color: 'Orange', device: 'auto', country: 'DE', ball: 'ball:logo', ballEquipmentVersion: 2,
    skin: { id: 'bumps', parts: ['cap'] }, inventory: ['bumps', 'cap', 'sunglasses', 'ball:white', 'color:Gold'], ...over });
  const random = { colorRandom: true, ballRandom: true } as const;

  it.each<[string, string, string, Partial<Profile>, 'colorRandom' | 'ballRandom' | null]>([
    ['colour', 'color:Gold', 'color', { color: 'Gold' }, 'colorRandom'],
    ['ball', 'ball:white', 'ball', { ball: 'ball:white' }, 'ballRandom'],
    ['part', 'sunglasses', 'skin', { skin: { id: 'bumps', parts: ['cap', 'sunglasses'] } }, null],
  ])('an owned %s changes only its own field and clears only its own Random flag', (_name, id, kind, change, flag) => {
    const plain = profile();
    expect(wearItem(plain, id)).toBe(kind);
    expect(plain).toStrictEqual(profile(change));

    const flagged = profile(random), expected = profile({ ...random, ...change });
    if (flag) delete expected[flag];
    expect(wearItem(flagged, id)).toBe(kind);
    expect(flagged).toStrictEqual(expected);
  });

  it('wears a free colour the inventory does not list', () => {
    const p = profile({ inventory: ['bumps'] });
    expect(wearItem(p, 'color:Blau')).toBe('color');
    expect(p.color).toBe('Blau');
  });

  it('changes nothing for an unowned item: a colour answers null, a ball, a part and an unknown id throw', () => {
    const p = profile({ ...random, inventory: ['bumps'] }), before = structuredClone(p);
    expect(wearItem(p, 'color:Gold')).toBeNull();
    for (const id of ['ball:white', 'sunglasses', 'nosuchitem']) expect(() => wearItem(p, id)).toThrow('not owned');
    expect(p).toStrictEqual(before);
  });

  it('a set wears its owned parts, colour and ball and clears both Random flags', () => {
    const parts = ['carrotnose', 'charcoaleyes', 'bobblebeanie'], inventory = [...parts, 'color:Schneemann', 'ball:snowball'];
    const worn = { skin: { id: 'bumps', parts }, color: 'Schneemann', ball: 'ball:snowball' } as const;
    for (const flags of [{}, random]) {
      const p = profile({ ...flags, inventory });
      expect(wearSet(p, 'snowman')).toEqual(worn);
      expect(p).toStrictEqual(profile({ inventory, ...worn, skin: { id: 'bumps', parts } }));
    }
  });

  it('a set without an owned colour or ball keeps both and their Random flags', () => {
    const inventory = ['santahat'], p = profile({ ...random, inventory });
    wearSet(p, 'santa');
    expect(p).toStrictEqual(profile({ ...random, inventory, skin: { id: 'bumps', parts: ['santahat'] } }));
  });
});
