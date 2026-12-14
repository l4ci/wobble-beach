import { describe, expect, it } from 'vitest';
import { MILESTONE_ITEMS } from '../../../src/data/level-rewards';
import { shopItems } from '../../../src/profile/shop';
import { FREE_ITEMS, ITEMS, baseItemId, exclusiveHead, itemById, normSkinRef, ownedFromSkin } from '../../../src/data/items';
import { PALETTES } from '../../../src/data/colors';
import { priceOf } from '../../../src/data/rarity';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { eyesForItem, PARTS } from '../../../src/render/skins/registry';

describe('ITEMS', () => {
  it('has unique ids', () => {
    const ids = ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('slot matches the anchor of the part', () => {
    const slotOf = { hair: 'hair', 'head-top': 'head-top', 'eye-line': 'eye-line', mouth: 'mouth', neck: 'neck', body: 'body' } as const;
    for (const i of ITEMS.filter((x) => x.slot !== 'headShape' && x.slot !== 'eyes')) {
      expect(PARTS[i.part], i.id).toBeDefined();
      expect(slotOf[PARTS[i.part].anchor], i.id).toBe(i.slot);
    }
  });
  it('every eyes product resolves without an overlay', () => {
    for (const i of ITEMS.filter(x => x.slot === 'eyes')) {
      expect(eyesForItem(i.id)?.id, i.id).toBe(i.part);
      expect(eyesForItem(i.id)?.draw, i.id).toBeTypeOf('function');
    }
  });
  it('every head shape in the catalog has a drawing', () => {
    for (const i of ITEMS.filter((x) => x.slot === 'headShape')) expect(HEAD_SHAPES[i.id], i.id).toBeDefined();
  });
  it('bumps stays free; head shapes and simple parts sell at the price rule', () => {
    expect(FREE_ITEMS).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange']);
    expect(itemById('bumps')!.price).toBe(0);
    for (const id of ['plain', 'sunglasses', 'cap', 'headband', 'lei', 'cap:rot']) {
      expect(itemById(id)!.price, id).toBe(priceOf(id));
      expect(priceOf(id), id).toBeGreaterThan(0);
    }
  });
  it('variant carries a colour from the palettes', () => {
    expect(itemById('cap:rot')!.tint).toEqual({ fill: PALETTES.Rot.base, edge: PALETTES.Rot.line });
    expect(itemById('sunglasses:rosa')!.tint).toEqual({ fill: PALETTES.Pink.base, edge: PALETTES.Pink.line });
    expect(itemById('cap')!.tint).toBeUndefined();
  });
  it('itemById does not know unknown ids', () => { expect(itemById('hat-of-doom')).toBeUndefined(); });
});

describe('ownedFromSkin', () => {
  it('head shape and parts, known ones only', () => {
    expect(ownedFromSkin({ id: 'plain', parts: ['cap', 'cap:rot', 'nope'] })).toEqual(['plain', 'cap', 'cap:rot']);
    expect(ownedFromSkin({ id: 'bumps', parts: [] })).toEqual(['bumps']);
  });
});

describe('hair or head shape', () => {
  it('normSkinRef: hair and non-default head → hair on the default head', () => {
    expect(normSkinRef({ id: 'spiky', parts: ['cap', 'shorthair'] })).toEqual({ id: 'bumps', parts: ['cap', 'shorthair'] });
  });
  it('tinted hair counts like base hair', () => {
    expect(normSkinRef({ id: 'plain', parts: ['curls:rot'] })).toEqual({ id: 'bumps', parts: ['curls:rot'] });
  });
  it('leaves head shape without hair and hair on the default head untouched (idempotent, same reference)', () => {
    const spiky = { id: 'spiky', parts: ['cap'] }, hair = { id: 'bumps', parts: ['shorthair'] };
    expect(exclusiveHead(spiky)).toBe(spiky);
    expect(exclusiveHead(hair)).toBe(hair);
    const once = normSkinRef({ id: 'spiky', parts: ['shorthair'] });
    expect(normSkinRef(once)).toEqual(once);
  });
  it('mustache (slot mouth) is not hair', () => {
    expect(normSkinRef({ id: 'spiky', parts: ['walrus'] })).toEqual({ id: 'spiky', parts: ['walrus'] });
  });
});

describe('one eyes item per skin', () => {
  it('normSkinRef keeps only the first eyes item; other parts keep their order', () => {
    expect(normSkinRef({ id: 'bumps', parts: ['cap', 'roundeyes:blau', 'cateyes', 'walrus'] }))
      .toEqual({ id: 'bumps', parts: ['cap', 'roundeyes:blau', 'walrus'] });
  });
  it('is idempotent and leaves a single eyes item untouched', () => {
    const once = normSkinRef({ id: 'bumps', parts: ['roundeyes', 'cyclops'] });
    expect(normSkinRef(once)).toEqual(once);
    expect(normSkinRef({ id: 'bumps', parts: ['cyclops'] })).toEqual({ id: 'bumps', parts: ['cyclops'] });
  });
});

describe('baseItemId', () => {
  it('gives the base item of every colour and keeps base items and unknown ids', () => {
    expect(baseItemId('cap:rot')).toBe('cap');
    expect(baseItemId('cap:gold')).toBe('cap');
    expect(baseItemId('cap')).toBe('cap');
    expect(baseItemId('removed:rot')).toBe('removed:rot');
    for (const item of ITEMS) expect(itemById(baseItemId(item.id)), item.id).toBeDefined();
  });
});

describe('level items', () => {
  it('each milestone item exists, has a drawing and a level', () => {
    for (const [lvl, id] of Object.entries(MILESTONE_ITEMS)) {
      const item = itemById(id);
      expect(item, id).toBeDefined(); expect(item!.level, id).toBe(Number(lvl));
      expect(PARTS[item!.part], id).toBeDefined();
    }
    expect(Object.keys(MILESTONE_ITEMS).map(Number)).toEqual([5, 15, 25, 35]);
  });
  it('no level item is in the shop', () => {
    const shop = new Set(shopItems().map(i => i.id));
    for (const id of Object.values(MILESTONE_ITEMS)) expect(shop.has(id), id).toBe(false);
  });
});
