import { itemById } from '../../../src/data/items';
import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import type { InventoryFacts, InventoryLabels } from '../../../src/ui/contracts/inventory';
import { inventoryPreviewSkin, inventoryView, wardrobeSetSections, wardrobeSets } from '../../../src/ui/screens/inventory-model';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';

const labels: InventoryLabels = {
  random: 'Random', item: id => `Item ${id}`, part: part => `Part ${part}`,
  color: name => `Colour ${name}`, gold: n => `${n} gold`,
};
const profile = (): Profile => ({
  id: 'p1', name: 'Ada', country: 'DE', device: 'wasd', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2,
  skin: { id: 'bumps', parts: ['cap:rot'] }, inventory: ['bumps', 'cap:rot', 'ball:logo'],
});
const facts = (over: Partial<InventoryFacts> = {}): InventoryFacts => ({
  profile: profile(), stats: { ...newProfileStats(), gold: 500 }, category: 'head-top', picked: null, preview: null, ...over,
});
const view = (over: Partial<InventoryFacts> = {}) => inventoryView(facts(over), labels);

describe('inventoryView', () => {
  afterEach(() => setLang('de'));

  it('runs without a DOM, uses only the supplied labels and leaves its inputs untouched', () => {
    expect(typeof document).toBe('undefined');
    const input = facts({ picked: 'cap', preview: 'cap:gelb' }), before = structuredClone(input);
    setLang('de');
    const first = inventoryView(input, labels);
    setLang('en');
    expect(inventoryView(input, labels)).toEqual(first);
    expect(first.tiles.find(t => t.part === 'cap')).toMatchObject({ name: 'Part cap', worn: true, owned: true });
    expect(input).toEqual(before);
  });

  it('keeps the variants and action row open for an owned worn colour without offering a purchase', () => {
    const result = view({ picked: 'cap' });
    expect(result.variants?.filter(w => w.on).map(w => w.id)).toEqual(['cap:rot']);
    expect(result.buyBar).toMatchObject({ hidden: false, bare: true, actionId: 'cap:rot', status: { kind: 'owned' }, disabled: true, cancelVisible: false });
    expect(view().buyBar).toMatchObject({ hidden: true, actionId: null });
    expect(view({ picked: 'missing' }).variants).toBeNull();
  });

  it('previews a locked variant while keeping ownership and the saved outfit intact', () => {
    const result = view({ picked: 'cap', preview: 'cap:gelb' });
    expect(result.variants?.find(w => w.id === 'cap:gelb')).toMatchObject({ on: true, owned: false });
    expect(result.buyBar).toMatchObject({ bare: true, actionId: 'cap:gelb', status: { kind: 'buyable' }, disabled: false, price: 60, cancelVisible: true });
    expect(view({ preview: 'cap:gelb', stats: { ...newProfileStats(), gold: 59 } }).buyBar)
      .toMatchObject({ status: { kind: 'short', missing: 1 }, disabled: true });
    expect(view({ picked: 'cap', preview: 'sunglasses' }).buyBar.bare).toBe(false);
  });

  it('disables level rewards and a locked base item without a trial', () => {
    expect(view({ picked: 'cap', preview: 'cap:gold' }).buyBar).toMatchObject({ status: { kind: 'level' }, disabled: true });
    const p = profile(); p.inventory = ['bumps']; p.skin.parts = [];
    expect(view({ profile: p, picked: 'cap' }).buyBar).toMatchObject({ actionId: 'cap', status: { kind: 'buyable' }, disabled: true });
  });

  it('keeps the zero-gold fallback and leaves the action unpopulated without stats', () => {
    expect(view({ stats: undefined, preview: 'cap' })).toMatchObject({ gold: 0, buyBar: { status: null } });
    expect(view().gold).toBe(500);
  });

  it('offers None only for individual body slots and reflects the trial skin', () => {
    expect(view().none).toEqual({ slot: 'head-top', worn: false });
    expect(view({ category: 'neck' }).none).toEqual({ slot: 'neck', worn: true });
    expect(view({ category: 'neck', preview: 'lei' }).none).toEqual({ slot: 'neck', worn: false });
    for (const category of ['hair', 'ball', 'color'] as const) expect(view({ category }).none).toBeNull();
  });

  it('lists the colour category as tiles with Zufall first; a trial colour keeps the saved colour worn', () => {
    const p = profile(); p.colorRandom = true;
    const result = view({ profile: p, category: 'color', preview: 'color:Pink' });
    expect(result.tiles[0]).toMatchObject({ part: 'random', worn: true });
    expect(result.tiles.find(x => x.part === 'Pink')).toMatchObject({ owned: false, worn: false, price: 120 });
    expect(view({ category: 'color' }).tiles.filter(x => x.worn).map(x => x.part)).toEqual(['Blau']);
  });

  it('marks only Random as worn for balls while retaining the current concrete pick', () => {
    const p = profile(); p.ballRandom = true;
    const result = view({ profile: p, category: 'ball' });
    expect(result.tiles.filter(t => t.worn).map(t => t.part)).toEqual(['random']);
    expect(result.tiles[0]).toMatchObject({ owned: true, name: 'Random', price: 0 });
    expect(result.tiles.find(t => t.id === p.ball)).toMatchObject({ name: `Item ${p.ball}`, owned: true, worn: false });
  });
});

describe('inventoryPreviewSkin', () => {
  it('applies only cosmetic trials and keeps ball and colour trials out of the skin', () => {
    const skin = profile().skin;
    expect(inventoryPreviewSkin(skin, 'cap:gelb').parts).toEqual(['cap:gelb']);
    for (const preview of [null, 'ball:beach', 'color:Pink']) expect(inventoryPreviewSkin(skin, preview)).toBe(skin);
    expect(skin.parts).toEqual(['cap:rot']);
  });
});

it('disables a seasonal preview purchase out of season and keeps owned variants available', () => {
  const item = itemById('cap:gelb')!, previous = item.season;
  item.season = 'winter';
  try {
    expect(view({ picked: 'cap', preview: item.id, seasons: [] }).buyBar).toMatchObject({
      disabled: true, bare: false, season: 'winter', status: { kind: 'season', season: 'winter' },
    });
    expect(view({ picked: 'cap', preview: item.id, seasons: ['winter'] }).buyBar).toMatchObject({
      disabled: false, bare: false, season: 'winter', status: { kind: 'buyable' },
    });
    const p = profile(); p.inventory.push(item.id); p.skin.parts = [item.id];
    expect(view({ profile: p, picked: 'cap', seasons: [] }).tiles.find(t => t.part === 'cap')).toMatchObject({ owned: true, worn: true });
  } finally {
    if (previous === undefined) delete item.season; else item.season = previous;
  }
});

it('uses sample seasonal metadata without mutating the shipped catalog and clears it after preview', () => {
  const item = itemById('cap')!;
  const catalog = [{ ...item, season: 'winter' as const }];
  const input = { picked: 'cap', preview: 'cap', catalog };
  expect(view({ ...input, seasons: ['winter'] }).buyBar).toMatchObject({ season: 'winter', bare: false, disabled: false });
  expect(view({ ...input, seasons: [] }).buyBar).toMatchObject({ season: 'winter', disabled: true, status: { kind: 'season' } });
  expect(view({ ...input, preview: null }).buyBar).toMatchObject({ season: undefined, bare: true });
  expect(item.season).toBeUndefined();
});

it('retains winter metadata for the Snowman colour preview and clears the label once owned', () => {
  const input = { category: 'color' as const, picked: 'Schneemann', preview: 'color:Schneemann' };
  expect(view({ ...input, seasons: ['winter'] }).buyBar).toMatchObject({
    season: 'winter', price: 230, bare: false, disabled: false, status: { kind: 'buyable' },
  });
  expect(view({ ...input, seasons: [] }).buyBar).toMatchObject({
    season: 'winter', disabled: true, status: { kind: 'season', season: 'winter' },
  });
  const p = profile(); p.inventory.push('color:Schneemann');
  expect(view({ ...input, profile: p, seasons: [] }).buyBar).toMatchObject({
    season: undefined, action: 'equip', disabled: false, status: { kind: 'owned' },
  });
});

describe('wardrobeSets (#1282)', () => {
  it('lists only sets with an owned part, marks owned and worn parts, and a complete set', () => {
    const sets = wardrobeSets({ skin: { id: 'bumps', parts: ['santahat'] }, inventory: ['bumps', 'santahat', 'santabeard', 'elfhat', 'elfoutfit'] }, COSMETIC_SETS);
    expect(sets).toEqual([
      { id: 'santa', complete: false, worn: false, parts: [
        { id: 'santahat', owned: true, worn: true }, { id: 'santabeard', owned: true, worn: false }, { id: 'santaoutfit', owned: false, worn: false }] },
      { id: 'elf', complete: true, worn: false, parts: [{ id: 'elfhat', owned: true, worn: false }, { id: 'elfoutfit', owned: true, worn: false }] },
    ]);
    expect(wardrobeSets({ skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'cap'] }, COSMETIC_SETS)).toEqual([]);
  });
  it('calls a set worn once every owned part is worn, even when parts are missing', () => {
    const [santa] = wardrobeSets({ skin: { id: 'bumps', parts: ['santahat', 'santabeard'] }, inventory: ['bumps', 'santahat', 'santabeard'] }, COSMETIC_SETS);
    expect(santa).toMatchObject({ id: 'santa', worn: true, complete: false });
  });
});

describe('wardrobeSetSections (#1734)', () => {
  const p = { skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'knighthelmet', 'santahat', 'chefhat', 'apron', 'earmuffs'] };
  const shape = (seasons: Parameters<typeof wardrobeSetSections>[2]) => wardrobeSetSections(p, COSMETIC_SETS, seasons).map(s => [s.category, s.entries.map(w => w.id)]);
  it('groups the owned sets by the shop categories, Holidays in its fixed place out of season', () => {
    expect(shape([])).toEqual([['jobs', ['chef']], ['heroes', ['knight']], ['sport', ['ski']], ['holidays', ['santa']]]);
  });
  it('puts Holidays first while its season is active, as the shop does', () => {
    expect(shape(['winter'])[0]).toEqual(['holidays', ['santa']]);
  });
});
