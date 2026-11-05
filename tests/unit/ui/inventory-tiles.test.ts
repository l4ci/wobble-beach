import { setLang, t } from '../../../src/i18n';
import { describe, expect, it } from 'vitest';
import { tapTarget, tilesFor } from '../../../src/ui/screens/inventory';
import type { SkinRef } from '../../../src/config/types';

const prof = (skin: SkinRef, inventory: string[]) => ({ skin, inventory });
const bare: SkinRef = { id: 'bumps', parts: [] };
const tile = (slot: Parameters<typeof tilesFor>[0], p: ReturnType<typeof prof>, part: string) => tilesFor(slot, p).find(t => t.part === part)!;

describe('Vorschau', () => {
  it('Tipp auf die Vorschau-Kachel oder ihren Punkt verwirft die Vorschau', () => {
    const t = tile('head-top', prof({ id: 'bumps', parts: ['cap:rot'] }, ['bumps']), 'cap');
    expect(t).toMatchObject({ owned: false, worn: true });
    expect(tapTarget(t)).toEqual({ kind: 'clear' });
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:rot'))).toEqual({ kind: 'clear' });
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:gelb'))).toEqual({ kind: 'locked', id: 'cap:gelb', price: 60 });
  });
});

describe('tilesFor', () => {
  it('shows four eye shapes and previews color ownership independently of glasses', () => {
    const p = prof({ id: 'bumps', parts: ['sunglasses:rosa', 'cateyes:grün'] }, ['bumps', 'sunglasses:rosa', 'cateyes:grün']);
    const eyes = tilesFor('eyes', p);
    expect(eyes.map(t => t.part)).toEqual(['roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes']);
    const cat = eyes.find(t => t.part === 'cateyes')!;
    expect(cat).toMatchObject({ owned: true, worn: true, name: 'Katzenaugen' });
    expect(tapTarget(cat)).toEqual({ kind: 'unequip', slot: 'eyes' });
    expect(tapTarget(cat, cat.swatches.find(s => s.id === 'cateyes:lila'))).toEqual({ kind: 'locked', id: 'cateyes:lila', price: 60 });
    expect(tilesFor('eye-line', p).map(t => [t.part, t.worn])).toEqual([['sunglasses', true]]);
  });
  it('Besitz kommt nur über Varianten: nur cap:rot → Kachel besessen, Basis-Punkt gesperrt', () => {
    const t = tile('head-top', prof(bare, ['bumps', 'cap:rot']), 'cap');
    expect(t.owned).toBe(true);
    expect(t.swatches[0]).toMatchObject({ id: 'cap', owned: false });
    expect(t.swatches[1]).toMatchObject({ id: 'cap:rot', owned: true, on: false });
    expect(tapTarget(t)).toEqual({ kind: 'equip', id: 'cap:rot' });
  });
  it('Basis bevorzugt, wenn besessen', () => {
    const t = tile('head-top', prof(bare, ['bumps', 'cap:rot', 'cap']), 'cap');
    expect(tapTarget(t)).toEqual({ kind: 'equip', id: 'cap' });
  });
  it('getragene Kachel antippen leert den Slot, egal welche Variante', () => {
    const t = tile('head-top', prof({ id: 'bumps', parts: ['cap:gelb'] }, ['bumps', 'cap:gelb']), 'cap');
    expect(t.worn).toBe(true);
    expect(t.swatches.find(s => s.id === 'cap:gelb')!.on).toBe(true);
    expect(tapTarget(t)).toEqual({ kind: 'unequip', slot: 'head-top' });
  });
  it('Farbpunkt einer besessenen Variante zieht genau diese an, auch bei getragener Kachel', () => {
    const p = prof({ id: 'bumps', parts: ['cap:gelb'] }, ['bumps', 'cap:gelb', 'cap:rot']);
    const t = tile('head-top', p, 'cap');
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:rot'))).toEqual({ kind: 'equip', id: 'cap:rot' });
  });
  it('Kopfform-Kachel liefert nie unequip', () => {
    const t = tilesFor('headShape', prof(bare, ['bumps'])).find(x => x.part === 'bumps')!;
    expect(t.worn).toBe(true);
    expect(tapTarget(t)).not.toMatchObject({ kind: 'unequip' });
  });
  it('nicht besessene Kachel: locked mit Basispreis', () => {
    const p = prof(bare, ['bumps']);
    expect(tapTarget(tile('headShape', p, 'plain'))).toEqual({ kind: 'locked', id: 'plain', price: 150 });
    expect(tapTarget(tile('head-top', p, 'cap'))).toEqual({ kind: 'locked', id: 'cap', price: 100 });
  });
  it('nicht besessener Punkt: locked mit Variantenpreis', () => {
    const t = tile('head-top', prof(bare, ['bumps', 'cap']), 'cap');
    expect(tapTarget(t, t.swatches.find(s => s.id === 'cap:lila'))).toEqual({ kind: 'locked', id: 'cap:lila', price: 60 });
  });
  it('Punktreihenfolge = ITEMS-Reihenfolge, Teile ohne Varianten haben keine Punkte', () => {
    expect(tile('head-top', prof(bare, []), 'cap').swatches.map(s => s.id)).toEqual(['cap', 'cap:rot', 'cap:gelb', 'cap:lila']);
    expect(tilesFor('headShape', prof(bare, [])).every(t => t.swatches.length === 0)).toBe(true);
  });
  it('eine Kachel pro Teil in ITEMS-Reihenfolge', () => {
    expect(tilesFor('head-top', prof(bare, [])).map(t => t.part)).toEqual(['cap', 'headband', 'napoleon', 'crown', 'pirate', 'bikehelmet', 'soldierhelmet', 'wizard']);
    expect(tilesFor('headShape', prof(bare, [])).map(t => t.part)).toEqual(['bumps', 'plain', 'spiky']);
  });
});

for (const [lang, name] of [['de', 'Stachelig'], ['en', 'Spiky']] as const) {
  it(`names and equips spiky in ${lang}`, () => {
    setLang(lang);
    try {
      const t = tile('headShape', prof({ id: 'spiky', parts: [] }, ['bumps', 'spiky']), 'spiky');
      expect(t.name).toBe(name);
      expect(t).toMatchObject({ owned: true, worn: true, price: 150 });
      expect(tapTarget(t)).toEqual({ kind: 'equip', id: 'spiky' });
    } finally { setLang('de'); }
  });
}


describe('ball inventory', () => {
  it('shows owned and locked balls, retaining the equipped ball while previewing or clearing', () => {
    const p = { ...prof(bare, ['bumps', 'ball:logo', 'ball:white']), ball: 'ball:white' as const };
    const before = structuredClone(p);
    const balls = tilesFor('ball', p);
    expect(balls).toHaveLength(15);
    const white = balls.find(t => t.id === 'ball:white')!;
    expect(white).toMatchObject({ owned: true, worn: true, price: 100 });
    expect(tapTarget(white)).toEqual({ kind: 'equip', id: 'ball:white' });
    expect(tapTarget(balls.find(t => t.id === 'ball:donut')!)).toEqual({ kind: 'locked', id: 'ball:donut', price: 100 });
    expect(p).toEqual(before);
  });
  it.each([['de', 'Bälle'], ['en', 'Balls']] as const)('translates category and ball names in %s', (lang, label) => {
    setLang(lang);
    try {
      expect(t('screens.inv.cat.ball')).toBe(label);
      expect(tilesFor('ball', { ...prof(bare, ['ball:logo']), ball: 'ball:logo' }).find(b => b.id === 'ball:logo')!.name).toBe(t('ball.14'));
    } finally { setLang('de'); }
  });
});
