import { describe, expect, it } from 'vitest';
import { buy, buyStatus } from '../../../src/profile/shop';
import { newProfileStats } from '../../../src/profile/model';
import { equip, equipBall, equipSet, equippedIn, unequip, withItem, wornIn } from '../../../src/profile/inventory';
import { categoryOfSlot, slotsInCategory } from '../../../src/profile/categories';

const p = (skin: { id: string; parts: string[] }, inventory: string[]) => ({ skin, inventory });
const OWNED = ['bumps', 'plain', 'cap', 'cap:rot', 'headband', 'sunglasses', 'lei'];

describe('equip', () => {
  it('setzt ein besessenes Teil in einen freien Slot', () => {
    expect(equip(p({ id: 'bumps', parts: [] }, OWNED), 'cap')).toEqual({ id: 'bumps', parts: ['cap'] });
  });
  it('ersetzt das Item im selben Slot (cap → cap:rot, headband → cap)', () => {
    expect(equip(p({ id: 'bumps', parts: ['cap'] }, OWNED), 'cap:rot').parts).toEqual(['cap:rot']);
    expect(equip(p({ id: 'bumps', parts: ['headband', 'lei'] }, OWNED), 'cap').parts).toEqual(['lei', 'cap']);
  });
  it('wirft bei nicht besessenem Item', () => {
    expect(() => equip(p({ id: 'bumps', parts: [] }, ['bumps']), 'cap')).toThrow('not owned');
  });
  it('wirft bei unbekannter ID', () => {
    expect(() => equip(p({ id: 'bumps', parts: [] }, ['hat-of-doom']), 'hat-of-doom')).toThrow('not owned');
  });
  it('Kopfform ersetzt skin.id und lässt die Teile', () => {
    expect(equip(p({ id: 'bumps', parts: ['cap'] }, OWNED), 'plain')).toEqual({ id: 'plain', parts: ['cap'] });
  });
  it('mutiert das Profil nicht', () => {
    const prof = p({ id: 'bumps', parts: ['cap'] }, OWNED);
    equip(prof, 'headband');
    expect(prof.skin).toEqual({ id: 'bumps', parts: ['cap'] });
  });
});

describe('unequip', () => {
  it('entfernt das Teil des Slots', () => {
    expect(unequip(p({ id: 'bumps', parts: ['cap:rot', 'lei'] }, OWNED), 'head-top')).toEqual({ id: 'bumps', parts: ['lei'] });
  });
  it('ist ein No-op bei leerem Slot', () => {
    expect(unequip(p({ id: 'bumps', parts: ['lei'] }, OWNED), 'eye-line').parts).toEqual(['lei']);
  });
  it('Kopfform fällt auf den freien Standard zurück', () => {
    expect(unequip(p({ id: 'plain', parts: ['cap'] }, OWNED), 'headShape')).toEqual({ id: 'bumps', parts: ['cap'] });
  });
});

describe('equippedIn', () => {
  it('liefert die getragene ID je Slot oder null', () => {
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
  it('trägt Lei und Gürtel gleichzeitig und ersetzt nur den Gürtel', () => {
    const lei = withItem({ id: 'bumps', parts: [] }, 'lei');
    const both = withItem(lei, 'leatherbelt');
    expect(both.parts).toEqual(['lei', 'leatherbelt']);
    expect(withItem(both, 'piratebelt:blau').parts).toEqual(['lei', 'piratebelt:blau']);
  });
  it('ersetzt nur den Slot und prüft keinen Besitz', () => {
    expect(withItem({ id: 'bumps', parts: ['lei', 'cap'] }, 'cap:rot')).toEqual({ id: 'bumps', parts: ['lei', 'cap:rot'] });
    expect(withItem({ id: 'bumps', parts: ['cap'] }, 'plain')).toEqual({ id: 'plain', parts: ['cap'] });
  });
  it('mutiert den Skin nicht', () => {
    const skin = { id: 'bumps', parts: ['cap'] };
    withItem(skin, 'headband');
    expect(skin).toEqual({ id: 'bumps', parts: ['cap'] });
  });
  it('wirft bei unbekannter ID; equip prüft weiter den Besitz', () => {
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

describe('Haar oder Kopfform (exklusiv)', () => {
  it('Haar setzt den Standardkopf unter sich', () => {
    expect(withItem({ id: 'spiky', parts: [] }, 'shorthair')).toEqual({ id: 'bumps', parts: ['shorthair'] });
    expect(withItem({ id: 'plain', parts: ['cap'] }, 'shorthair:rot')).toEqual({ id: 'bumps', parts: ['cap', 'shorthair:rot'] });
  });
  it('Haar auf dem Standardkopf bleibt, Haarwechsel ersetzt nur das Haar', () => {
    expect(withItem({ id: 'bumps', parts: ['shorthair'] }, 'curls')).toEqual({ id: 'bumps', parts: ['curls'] });
  });
  it('jede Kopfform entfernt das Haar, auch der Standardkopf; andere Teile bleiben', () => {
    expect(withItem({ id: 'bumps', parts: ['cap', 'shorthair'] }, 'spiky')).toEqual({ id: 'spiky', parts: ['cap'] });
    expect(withItem({ id: 'bumps', parts: ['shorthair:rot'] }, 'bumps')).toEqual({ id: 'bumps', parts: [] });
  });
  it('Haar ablegen lässt den Standardkopf', () => {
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
    expect(buyStatus(prof, st, 'crown:gold')).toEqual({ kind: 'level', level: 20 });
    expect(() => buy(prof, st, 'crown:gold')).toThrow();
  });
});

describe('equipSet (#1282)', () => {
  const worn = { id: 'bumps', parts: ['cap', 'sunglasses', 'lei', 'tutu'] };
  it('equips the owned parts of a set, replaces the worn head-top and leaves the other slots alone', () => {
    const skin = equipSet(p(worn, ['bumps', 'cap', 'santahat', 'santabeard']), 'santa').skin;
    expect(equippedIn(skin, 'head-top')).toBe('santahat');
    expect(equippedIn(skin, 'mouth')).toBe('santabeard');
    expect(equippedIn(skin, 'eye-line')).toBe('sunglasses');
    expect(equippedIn(skin, 'neck')).toBe('lei');
    expect(equippedIn(skin, 'body')).toBe('tutu');   // the outfit is not owned
    expect(skin.parts).not.toContain('santaoutfit');
  });
  it('keeps worn hair on the default head when the set brings a head-top', () => {
    const skin = equipSet(p({ id: 'bumps', parts: ['curls'] }, ['bumps', 'curls', 'elfhat', 'elfoutfit']), 'elf').skin;
    expect(skin).toEqual({ id: 'bumps', parts: ['curls', 'elfhat', 'elfoutfit'] });
  });
  it('returns the skin unchanged when no part is owned, and never mutates the profile', () => {
    const profile = p({ id: 'bumps', parts: ['cap'] }, ['bumps', 'cap']);
    expect(equipSet(profile, 'santa').skin).toEqual({ id: 'bumps', parts: ['cap'] });
    equipSet(p(profile.skin, [...profile.inventory, 'santahat']), 'santa');
    expect(profile.skin).toEqual({ id: 'bumps', parts: ['cap'] });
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
  const old = ['carrotnose', 'charcoaleyes', 'bobblebeanie'];
  const profile = p(skin, [...old, 'color:Schneemann', 'ball:snowball']);
  expect(equipSet(profile, 'snowman')).toEqual({ skin: { id: 'bumps', parts: ['lei', ...old] }, color: 'Schneemann', ball: 'ball:snowball' });
  expect(equipSet(p(skin, ['color:Schneemann']), 'snowman')).toEqual({ skin, color: 'Schneemann' });
  expect(equipSet(p(skin, ['ball:snowball']), 'snowman')).toEqual({ skin, ball: 'ball:snowball' });
  expect(equipSet(p(skin, []), 'snowman')).toEqual({ skin });
  expect(profile.skin).toBe(skin);
});
