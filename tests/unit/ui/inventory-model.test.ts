import * as wardrobeModel from '../../../src/ui/screens/inventory-model';
import { FEATURED_TAB, featuredShop, SETS_TAB, seasonTab } from '../../../src/profile/shop';
import { itemById } from '../../../src/data/items';
import { RARITY_LEVEL, gateLevelOf, rarityOf, type Rarity, priceOf } from '../../../src/data/rarity';
import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import type { InventoryFacts, InventoryLabels } from '../../../src/ui/contracts/inventory';
import { inventoryPreviewSkin, inventoryView, wardrobeSetSections, wardrobeSets } from '../../../src/ui/screens/inventory-model';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { SEASON_IDS } from '../../../src/data/seasons';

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
    expect(result.buyBar).toMatchObject({ hidden: false, actionId: 'cap:rot', status: { kind: 'owned' }, disabled: true, cancelVisible: false });
    expect(view().buyBar).toMatchObject({ hidden: true, actionId: null });
    expect(view({ picked: 'missing' }).variants).toBeNull();
  });

  it('previews a locked variant while keeping ownership and the saved outfit intact', () => {
    const result = view({ picked: 'cap', preview: 'cap:gelb' });
    expect(result.variants?.find(w => w.id === 'cap:gelb')).toMatchObject({ on: true, owned: false });
    expect(result.buyBar).toMatchObject({ actionId: 'cap:gelb', status: { kind: 'buyable' }, disabled: false, price: priceOf('cap:gelb'), cancelVisible: true });
    expect(view({ preview: 'cap:gelb', stats: { ...newProfileStats(), gold: priceOf('cap:gelb') - 1 } }).buyBar)
      .toMatchObject({ status: { kind: 'short', missing: 1 }, disabled: true });
    expect(view({ picked: 'cap', preview: 'sunglasses' }).buyBar).toMatchObject({ hidden: false, actionId: 'sunglasses' });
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
    expect(result.tiles.find(x => x.part === 'Pink')).toMatchObject({ owned: false, worn: false, price: priceOf('color:Pink') });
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

// #1764: the buy bar reads the same item records as the tile list, so a fixture catalog cannot make a state the game never shows.
it('reads a previewed item from the records the tiles list, never from a passed-in catalog', () => {
  const sample = [{ ...itemById('cap')!, season: 'winter' as const }];
  const v = inventoryView({ ...facts({ picked: 'cap', preview: 'cap' }), seasons: [], catalog: sample } as InventoryFacts, labels);
  expect(v.tiles.some(t => t.part === 'cap')).toBe(true);
  expect(v.buyBar.status).toEqual({ kind: 'buyable' });
  expect(v.buyBar).not.toHaveProperty('season');
});

describe('wardrobeSets (#1282)', () => {
  it('keeps complete and incomplete sets with their owned and worn states', () => {
    const sets = wardrobeSets({ color: 'Blau' as const, ball: 'ball:logo' as const, skin: { id: 'bumps', parts: ['santahat'] }, inventory: ['bumps', 'santahat', 'santabeard', 'elfhat', 'elfoutfit'] }, COSMETIC_SETS);
    expect(sets.filter(set => set.complete)).toMatchObject([
      { id: 'elf', complete: true, worn: false, parts: [{ id: 'elfhat', owned: true, worn: false }, { id: 'elfoutfit', owned: true, worn: false }] },
    ]);
    expect(wardrobeSets({ color: 'Blau' as const, ball: 'ball:logo' as const, skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'cap'] }, COSMETIC_SETS).every(set => !set.complete)).toBe(true);
  });
  it('calls a complete set worn only when every part is worn', () => {
    const [santa] = wardrobeSets({ color: 'Blau' as const, ball: 'ball:logo' as const, skin: { id: 'bumps', parts: ['santahat', 'santabeard', 'santaoutfit'] }, inventory: ['bumps', 'santahat', 'santabeard', 'santaoutfit'] }, COSMETIC_SETS);
    expect(santa).toMatchObject({ id: 'santa', worn: true, complete: true });
  });
});

describe('wardrobeSetSections (#1734)', () => {
  const p = { color: 'Blau' as const, ball: 'ball:logo' as const, skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'knighthelmet', 'knightarmor', 'santahat', 'santabeard', 'santaoutfit', 'chefhat', 'apron', 'earmuffs', 'skigoggles', 'skisuit'] };
  const shape = (seasons: Parameters<typeof wardrobeSetSections>[2]) => wardrobeSetSections(p, COSMETIC_SETS, seasons).map(s => [s.category, s.entries.map(w => w.id)]);
  it('groups visible sets by category, omitting empty seasonal categories', () => {
    expect(shape([]).map(section => section[0])).toEqual(['beach', 'jobs', 'heroes', 'animals', 'sport', 'style', 'holidays']);
    expect(shape([]).flatMap(section => section[1])).toContain('santa');
    expect(shape([]).flatMap(section => section[1])).toContain('ski');
    expect(shape([]).flatMap(section => section[1])).not.toContain('gingerbread');
  });
  it('puts Holidays first while its season is active', () => {
    expect(shape(['christmas'])[0][0]).toBe('holidays');
    expect(shape(['christmas'])[0][1]).toContain('santa');
  });
});

it('wardrobe sets require the owned colour and ball to be worn, with Random off', () => {
  const p = { skin: { id: 'bumps', parts: ['carrotnose', 'charcoaleyes', 'bobblebeanie'] }, inventory: ['carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann', 'ball:snowball'], color: 'Schneemann' as const, ball: 'ball:snowball' as const };
  const worn = (profile: Parameters<typeof wardrobeSets>[0]) => wardrobeSets(profile, COSMETIC_SETS, ['winter']).find(s => s.id === 'snowman')?.worn;
  expect(worn(p)).toBe(true);
  expect(worn({ ...p, color: 'Blau' })).toBe(false);
  expect(worn({ ...p, ball: 'ball:logo' })).toBe(false);
  // Random keeps a concrete pick but does not wear it as a chosen part.
  expect(worn({ ...p, colorRandom: true })).toBe(false);
  expect(worn({ ...p, ballRandom: true })).toBe(false);
  expect(worn({ ...p, skin: { id: 'bumps', parts: [] }, inventory: ['color:Schneemann'] })).toBe(false);
  for (const missing of p.inventory) {
    expect(wardrobeSets({ ...p, inventory: p.inventory.filter(id => id !== missing) }, COSMETIC_SETS, ['winter']).find(set => set.id === 'snowman'), `missing ${missing}`).toMatchObject({ complete: false, worn: false });
  }
});


describe('wardrobe New tab (#2296 T1)', () => {
  it('New tab lists the newest release, owned included', () => {
    const newest = featuredShop().newest!;
    const p = profile(); p.inventory.push(newest.items[0].id);
    const tiles = wardrobeModel.tilesFor(FEATURED_TAB, p, labels);
    expect(tiles.flatMap(tile => tile.swatches.length ? tile.swatches.map(s => s.id) : [tile.id]).sort()).toEqual(newest.items.map(i => i.id).sort());
    expect(tiles.some(tile => tile.id === newest.items[0].id && tile.owned || tile.swatches.some(s => s.id === newest.items[0].id && s.owned))).toBe(true);
    expect(tiles.some(tile => !tile.owned)).toBe(true);
  });
  it('models New, first active season, then Sets as the showcase fallback', () => {
    const start = wardrobeModel.wardrobeStartTab;
    expect(start(['winter'])).toBe(FEATURED_TAB);
    expect(start(['winter', 'halloween'], '0.0.0')).toBe(seasonTab('winter'));
    expect(start([], '0.0.0')).toBe(SETS_TAB);
  });
  it('omits New when no release has items', () => {
    const tabs = wardrobeModel.wardrobeTabs;
    expect(tabs([ ], '0.0.0')).not.toContain(FEATURED_TAB);
    expect(tabs([ ])[0]).toBe(FEATURED_TAB);
  });
});


describe('wardrobe season tabs and merged sets (#2296 T2)', () => {
  it('season tab lists unowned seasonal items while categories still hide them', () => {
    const p = profile();
    const tiles = wardrobeModel.tilesFor('seasonal:winter', { ...p, seasons: ['winter'] }, labels);
    expect(tiles.some(tile => tile.id === 'earmuffs' && !tile.owned)).toBe(true);
    expect(wardrobeModel.tilesFor('head-top', p, labels).some(tile => tile.id === 'earmuffs')).toBe(false);
  });
  it('puts active seasons in calendar order, then Sets, Ball and the Wobble categories', () => {
    expect(wardrobeModel.wardrobeTabs(['christmas', 'winter', 'christmas']).slice(0, 6)).toEqual(['featured', 'seasonal:christmas', 'seasonal:winter', 'sets', 'ball', 'color']);
  });
  it('includes incomplete sets with the canonical missing-part price', () => {
    const sets = wardrobeSets(profile(), COSMETIC_SETS);
    expect(sets.find(s => s.id === 'chef')).toMatchObject({ complete: false, worn: false, offered: true });
    expect(sets.find(s => s.id === 'chef')).toHaveProperty('price');
    expect(sets.find(s => s.id === 'santa')).toBeUndefined();
  });
});

it('formats a season countdown as days plus clock, with a zero floor (#2296)', () => {
  expect(wardrobeModel.countdownText(3 * 86400_000 + 4 * 3600_000 + 12 * 60_000 + 9_000)).toBe('3d 04:12:09');
  expect(wardrobeModel.countdownText(59 * 60_000 + 1_000)).toBe('00:59:01');
  expect(wardrobeModel.countdownText(-5)).toBe('00:00:00');
});


it('shows a seasonal set in season, else only when every part is owned (#2344)', () => {
  const santa = COSMETIC_SETS.find(set => set.id === 'santa')!;
  const p = profile();
  const some = { ...p, inventory: [...p.inventory, 'santabeard'] };
  expect(wardrobeSets(p, [santa], ['christmas'])).toMatchObject([{ id: 'santa', complete: false, offered: true }]);
  expect(wardrobeSets(some, [santa], ['christmas'])).toMatchObject([{ id: 'santa', complete: false, offered: true }]);
  expect(wardrobeSets(some, [santa], ['christmas'])[0].price).toBeGreaterThan(0);
  expect(wardrobeSets(p, [santa], [])).toEqual([]);
  expect(wardrobeSets(some, [santa], [])).toEqual([]);
  expect(wardrobeModel.tilesFor('mouth', some, labels).some(tile => tile.id === 'santabeard' && tile.owned)).toBe(true);
  expect(wardrobeSets({ ...p, inventory: [...p.inventory, ...santa.items] }, [santa], [])).toMatchObject([{ id: 'santa', complete: true }]);
});


describe('wardrobe rarity filter (#2297)', () => {
  const shownAt = (level: number) => new Set((Object.keys(RARITY_LEVEL) as Rarity[]).filter(r => RARITY_LEVEL[r] <= level));
  it.each([1, 10, 30])('defaults to unlocked rarities at level %i', level => {
    const shown = shownAt(level);
    const tiles = wardrobeModel.tilesFor('body', profile(), labels, shown);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every(tile => tile.owned || !rarityOf(tile.id) || shown.has(rarityOf(tile.id)!))).toBe(true);
    if (level === 30) expect(tiles.length).toBe(wardrobeModel.tilesFor('body', profile(), labels).length);
  });
  it('reveals locked tiers, keeps owned and unrated items, and allows empty categories', () => {
    const shown = new Set<Rarity>();
    const p = profile(); p.inventory.push('knightarmor');
    const tiles = wardrobeModel.tilesFor('body', p, labels, shown);
    expect(tiles.some(tile => tile.id === 'knightarmor' && tile.owned)).toBe(true);
    expect(tiles.every(tile => tile.owned || !rarityOf(tile.id))).toBe(true);
    expect(wardrobeModel.tilesFor('neck', profile(), labels, shown)).toEqual([]);
    expect(wardrobeModel.tilesFor('body', profile(), labels, new Set<Rarity>(['pearl'])).some(tile => rarityOf(tile.id) === 'pearl' && !tile.owned)).toBe(true);
  });
  it('filters New, leaves season tabs untouched, and filters sets by the rarest nonseasonal part', () => {
    const shown = new Set<Rarity>();
    const p = profile();
    expect(wardrobeModel.tilesFor(FEATURED_TAB, p, labels, shown).every(tile => tile.owned || !rarityOf(tile.id))).toBe(true);
    expect(wardrobeModel.tilesFor('seasonal:winter', { ...p, seasons: ['winter'] }, labels, shown)).toEqual(wardrobeModel.tilesFor('seasonal:winter', { ...p, seasons: ['winter'] }, labels));
    expect(wardrobeSets({ ...p, inventory: ['bumps'] }, COSMETIC_SETS, [], shown)).toEqual([]);
    const set = COSMETIC_SETS.find(set => set.items.some(id => gateLevelOf(id)))!;
    p.inventory.push(set.items[0]);
    expect(wardrobeSets(p, [set], [], shown)).toHaveLength(1);
  });
});
describe('season tab sets (#2491)', () => {
  const p = { ...profile(), inventory: ['bumps', 'santahat', 'elfhat', 'elfoutfit'] };
  const seasonSets = (season: Parameters<typeof wardrobeModel.wardrobeSeasonSets>[2], seasons: Parameters<typeof wardrobeModel.wardrobeSeasonSets>[3]) =>
    wardrobeModel.wardrobeSeasonSets(p, COSMETIC_SETS, season, seasons);
  it("lists only that season's sets, in the Sets tab order", () => {
    expect(seasonSets('winter', ['christmas', 'winter']).map(w => w.id)).toEqual(['snowman', 'gingerbread', 'penguin', 'ski']);
    expect(seasonSets('christmas', ['christmas', 'winter']).map(w => w.id)).toEqual(['santa', 'elf']);
  });
  it('offers an incomplete set with its price and wears a complete one', () => {
    const [santa, elf] = seasonSets('christmas', ['christmas']);
    expect(santa).toMatchObject({ id: 'santa', complete: false, offered: true });
    expect(santa.price).toBeGreaterThan(0);
    expect(santa.price).toBeLessThan(santa.fullPrice);
    expect(elf).toMatchObject({ id: 'elf', complete: true });
  });
  it('shows each set with the same state as the Sets tab (one model)', () => {
    const tab = wardrobeSetSections(p, COSMETIC_SETS, ['winter']).flatMap(section => section.entries);
    const season = seasonSets('winter', ['winter']);
    expect(season.length).toBeGreaterThan(0);
    for (const w of season) expect(w).toEqual(tab.find(entry => entry.id === w.id));
  });
  it('is empty for a season without sets', () => {
    expect(seasonSets('valentine', ['valentine'])).toEqual([]);
  });
  it('never leaves the Items heading above an empty grid: a season with sets keeps its item tiles under any rarity filter', () => {
    for (const season of SEASON_IDS) {
      if (!seasonSets(season, [season]).length) continue;
      const hidden = new Set<Rarity>();
      expect(wardrobeModel.tilesFor(seasonTab(season), { ...p, seasons: [season] }, labels, hidden).length, season).toBeGreaterThan(0);
    }
  });
});

describe('wardrobe two levels (#2608)', () => {
  const { groupOf, wardrobeLevels, wardrobeTabs } = wardrobeModel;
  it('maps every tab to one level-1 entry', () => {
    expect((([FEATURED_TAB, 'seasonal:winter', SETS_TAB, 'ball', 'color', 'hair', 'body']) as const).map(tab => groupOf(tab))).toEqual(['featured', 'seasons', 'sets', 'ball', 'wobble', 'wobble', 'wobble']);
  });
  it('level 1 is New, Seasons, Sets, Ball, Wobble; Seasons only while one runs', () => {
    expect(wardrobeLevels(wardrobeTabs(['winter']), 'color').first).toEqual(['featured', 'seasons', 'sets', 'ball', 'wobble']);
    expect(wardrobeLevels(wardrobeTabs([]), 'color').first).toEqual(['featured', 'sets', 'ball', 'wobble']);
  });
  it('Wobble opens a second row with every other category, Ball and the rest of level 1 have none', () => {
    const tabs = wardrobeTabs(['winter']);
    expect(wardrobeLevels(tabs, 'hair').second).toEqual(tabs.filter(t => groupOf(t) === 'wobble'));
    expect(wardrobeLevels(tabs, 'hair').second).toEqual(expect.arrayContaining(['color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body']));
    expect(wardrobeLevels(tabs, 'hair').second).not.toContain('ball');
    for (const tab of [FEATURED_TAB, SETS_TAB, 'ball'] as const) expect(wardrobeLevels(tabs, tab).second).toEqual([]);
  });
  it('one season opens directly, two seasons put the choice on the second row', () => {
    expect(wardrobeLevels(wardrobeTabs(['winter']), 'seasonal:winter').second).toEqual([]);
    expect(wardrobeLevels(wardrobeTabs(['christmas', 'winter']), 'seasonal:winter').second).toEqual(['seasonal:christmas', 'seasonal:winter']);
  });
  it('picks the tab a level-1 entry opens: the remembered one while it exists, else its first', () => {
    const tabs = wardrobeTabs(['christmas', 'winter']);
    const { tabOfGroup } = wardrobeModel;
    expect(tabOfGroup(tabs, 'wobble')).toBe('color');
    expect(tabOfGroup(tabs, 'wobble', 'neck')).toBe('neck');
    expect(tabOfGroup(tabs, 'wobble', 'seasonal:winter')).toBe('color');
    expect(tabOfGroup(tabs, 'seasons')).toBe('seasonal:christmas');
    expect(tabOfGroup(tabs, 'seasons', 'seasonal:winter')).toBe('seasonal:winter');
    expect(tabOfGroup(wardrobeTabs([]), 'seasons')).toBeUndefined();
    expect(tabOfGroup(tabs, 'featured')).toBe(FEATURED_TAB);
  });
});

describe('upright wardrobe: one list of categories (#2934)', () => {
  const { categoryEntryOf, wardrobeCategories, wardrobeTabs } = wardrobeModel;
  const PARTS = ['color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];
  it('holds every category once, in the order of the two levels, without Wobble itself', () => {
    expect(wardrobeCategories(wardrobeTabs(['winter']))).toEqual(['featured', 'seasons', 'sets', 'ball', ...PARTS]);
    expect(wardrobeCategories(wardrobeTabs([]))).toEqual(['featured', 'sets', 'ball', ...PARTS]);
  });
  it('two running seasons share one entry', () => {
    expect(wardrobeCategories(wardrobeTabs(['christmas', 'winter'])).filter(id => id === 'seasons')).toHaveLength(1);
  });
  it('maps the tab shown to its entry', () => {
    expect((['seasonal:winter', FEATURED_TAB, SETS_TAB, 'ball', 'head-top'] as const).map(categoryEntryOf)).toEqual(['seasons', 'featured', 'sets', 'ball', 'head-top']);
  });
});
