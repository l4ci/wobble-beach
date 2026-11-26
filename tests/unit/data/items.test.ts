import { describe, expect, it } from 'vitest';
import { MILESTONE_ITEMS } from '../../../src/data/level-rewards';
import { shopItems } from '../../../src/profile/shop';
import { FREE_ITEMS, ITEMS, exclusiveHead, itemById, normSkinRef, ownedFromSkin } from '../../../src/data/items';
import { PALETTES } from '../../../src/data/colors';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { eyesForItem, PARTS } from '../../../src/render/skins/registry';

describe('ITEMS', () => {
  it('hat eindeutige ids', () => {
    const ids = ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('Slot passt zum Anker des Teils', () => {
    const slotOf = { hair: 'hair', 'head-top': 'head-top', 'eye-line': 'eye-line', mouth: 'mouth', neck: 'neck', body: 'body' } as const;
    for (const i of ITEMS.filter((x) => x.slot !== 'headShape' && x.slot !== 'eyes')) {
      expect(PARTS[i.part], i.id).toBeDefined();
      expect(slotOf[PARTS[i.part].anchor], i.id).toBe(i.slot);
    }
  });
  it('jedes Augenprodukt löst ohne Overlay auf', () => {
    for (const i of ITEMS.filter(x => x.slot === 'eyes')) {
      expect(eyesForItem(i.id)?.id, i.id).toBe(i.part);
      expect(eyesForItem(i.id)?.draw, i.id).toBeTypeOf('function');
    }
  });
  it('jede Kopfform im Katalog hat eine Zeichnung', () => {
    for (const i of ITEMS.filter((x) => x.slot === 'headShape')) expect(HEAD_SHAPES[i.id], i.id).toBeDefined();
  });
  it('bumps bleibt frei; Kopfformen und einfache Teile folgen ihren Stufen', () => {
    expect(FREE_ITEMS).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange']);
    expect(itemById('bumps')!.price).toBe(0);
    expect(itemById('plain')!.price).toBe(240);
    for (const id of ['sunglasses', 'cap', 'headband', 'lei']) expect(itemById(id)!.price).toBe(({ sunglasses: 20, cap: 60, headband: 60, lei: 40 } as Record<string, number>)[id]);
    expect(itemById('cap:rot')!.price).toBe(60);
  });
  it('Variante trägt Farbe aus den Paletten', () => {
    expect(itemById('cap:rot')!.tint).toEqual({ fill: PALETTES.Rot.base, edge: PALETTES.Rot.line });
    expect(itemById('sunglasses:rosa')!.tint).toEqual({ fill: PALETTES.Pink.base, edge: PALETTES.Pink.line });
    expect(itemById('cap')!.tint).toBeUndefined();
  });
  it('itemById kennt Unbekanntes nicht', () => { expect(itemById('hat-of-doom')).toBeUndefined(); });
});

describe('ownedFromSkin', () => {
  it('Kopfform und Teile, nur bekannte', () => {
    expect(ownedFromSkin({ id: 'plain', parts: ['cap', 'cap:rot', 'nope'] })).toEqual(['plain', 'cap', 'cap:rot']);
    expect(ownedFromSkin({ id: 'bumps', parts: [] })).toEqual(['bumps']);
  });
});

describe('Haar oder Kopfform', () => {
  it('normSkinRef: Haar und Nicht-Standardkopf → Haar auf dem Standardkopf', () => {
    expect(normSkinRef({ id: 'spiky', parts: ['cap', 'shorthair'] })).toEqual({ id: 'bumps', parts: ['cap', 'shorthair'] });
  });
  it('getöntes Haar zählt wie Basis-Haar', () => {
    expect(normSkinRef({ id: 'plain', parts: ['curls:rot'] })).toEqual({ id: 'bumps', parts: ['curls:rot'] });
  });
  it('lässt Kopfform ohne Haar und Haar auf dem Standardkopf unberührt (idempotent, gleiche Referenz)', () => {
    const spiky = { id: 'spiky', parts: ['cap'] }, hair = { id: 'bumps', parts: ['shorthair'] };
    expect(exclusiveHead(spiky)).toBe(spiky);
    expect(exclusiveHead(hair)).toBe(hair);
    const once = normSkinRef({ id: 'spiky', parts: ['shorthair'] });
    expect(normSkinRef(once)).toEqual(once);
  });
  it('Bart (Slot mouth) ist kein Haar', () => {
    expect(normSkinRef({ id: 'spiky', parts: ['walrus'] })).toEqual({ id: 'spiky', parts: ['walrus'] });
  });
});

describe('ein Augen-Item je Skin', () => {
  it('normSkinRef behält nur das erste Augen-Item, übrige Teile bleiben in Reihenfolge', () => {
    expect(normSkinRef({ id: 'bumps', parts: ['cap', 'roundeyes:blau', 'cateyes', 'walrus'] }))
      .toEqual({ id: 'bumps', parts: ['cap', 'roundeyes:blau', 'walrus'] });
  });
  it('ist idempotent und lässt einzelnes Augen-Item unberührt', () => {
    const once = normSkinRef({ id: 'bumps', parts: ['roundeyes', 'cyclops'] });
    expect(normSkinRef(once)).toEqual(once);
    expect(normSkinRef({ id: 'bumps', parts: ['cyclops'] })).toEqual({ id: 'bumps', parts: ['cyclops'] });
  });
});

describe('level items', () => {
  it('each milestone item exists, has a drawing and a level', () => {
    for (const [lvl, id] of Object.entries(MILESTONE_ITEMS)) {
      const item = itemById(id);
      expect(item, id).toBeDefined(); expect(item!.level, id).toBe(Number(lvl));
      expect(PARTS[item!.part], id).toBeDefined();
    }
    expect(Object.keys(MILESTONE_ITEMS).map(Number)).toEqual([5, 10, 15, 20]);
  });
  it('no level item is in the shop', () => {
    const shop = new Set(shopItems().map(i => i.id));
    for (const id of Object.values(MILESTONE_ITEMS)) expect(shop.has(id), id).toBe(false);
  });
});
