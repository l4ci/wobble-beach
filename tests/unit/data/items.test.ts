import { describe, expect, it } from 'vitest';
import { FREE_ITEMS, ITEMS, itemById, ownedFromSkin } from '../../../src/data/items';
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
  it('bumps ist frei, plain kostet 200, Standardteile 125, Varianten 90', () => {
    expect(FREE_ITEMS).toEqual(['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange']);
    expect(itemById('bumps')!.price).toBe(0);
    expect(itemById('plain')!.price).toBe(200);
    for (const id of ['sunglasses', 'cap', 'headband', 'lei']) expect(itemById(id)!.price).toBe(125);
    expect(itemById('cap:rot')!.price).toBe(90);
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
