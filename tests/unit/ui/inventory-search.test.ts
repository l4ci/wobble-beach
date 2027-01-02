import { afterEach, describe, expect, it } from 'vitest';
import { RARITIES, type Rarity } from '../../../src/data/rarity';
import { SEASON_IDS } from '../../../src/data/seasons';
import { ITEMS } from '../../../src/data/items';
import { setLang, t } from '../../../src/i18n';
import { searchTiles, wardrobeTabs } from '../../../src/ui/screens/inventory-model';
import { tilesFor } from '../../../src/ui/screens/inventory';
import { itemLabel } from '../../../src/ui/item-label';
import { colorLabel } from '../../../src/data/colors';
import { DEFAULT_SKIN_REF } from '../../../src/render/skins/registry';
import type { InventoryLabels, InventoryTileInput } from '../../../src/ui/contracts/inventory';

const labels: InventoryLabels = { random: 'Random', item: itemLabel, part: part => part, color: colorLabel, gold: n => `${n}` };
const profile: InventoryTileInput = { skin: DEFAULT_SKIN_REF, inventory: [] };
/** Every vowel: a wide net over all names. */
const all = (p: InventoryTileInput, shown?: ReadonlySet<Rarity>) => [...new Map(['a', 'e', 'i', 'o', 'u', 'y'].flatMap(q => searchTiles(q, p, labels, shown)).map(tile => [tile.part, tile])).values()];

describe('searchTiles (#3312)', () => {
  afterEach(() => setLang('en'));

  it('finds items, colours and balls together, without the Random tiles', () => {
    const found = all(profile);
    expect(new Set(found.map(tile => tile.slot))).toEqual(new Set(['color', 'ball', ...ITEMS.map(item => item.slot)]));
    expect(found.some(tile => tile.part === 'random')).toBe(false);
  });

  it('gives each part once, so a tap finds its tile by the part', () => {
    const tiles = wardrobeTabs(SEASON_IDS).flatMap(tab => tilesFor(tab, { ...profile, seasons: SEASON_IDS }));
    const slots = new Map<string, string>();
    for (const tile of tiles.filter(tile => tile.part !== 'random')) {
      expect(slots.get(tile.part) ?? tile.slot, tile.part).toBe(tile.slot);
      slots.set(tile.part, tile.slot);
    }
    const found = searchTiles('a', { ...profile, seasons: SEASON_IDS }, labels);
    expect(new Set(found.map(tile => tile.part)).size).toBe(found.length);
  });

  it('keeps a seasonal item hidden out of season unless owned, and shows it while it is on sale', () => {
    const seasonal = ITEMS.find(item => item.season === 'winter')!;
    const ids = (p: InventoryTileInput) => all(p).flatMap(tile => [tile.id, ...tile.swatches.map(w => w.id)]);
    expect(ids(profile)).not.toContain(seasonal.id);
    expect(ids({ ...profile, inventory: [seasonal.id] })).toContain(seasonal.id);
    expect(ids({ ...profile, seasons: ['winter'] })).toContain(seasonal.id);
  });

  it('applies the rarity filter to what is not owned', () => {
    const onlyCommon = new Set<Rarity>([Object.keys(RARITIES)[0] as Rarity]);
    expect(all(profile, onlyCommon).length).toBeLessThan(all(profile).length);
  });

  it('searches the names of the current language', () => {
    const name = (id: string) => itemLabel(id);
    const english = name('cap');
    setLang('tr');
    const turkish = name('cap');
    expect(turkish).not.toBe(english);
    expect(searchTiles(turkish.toUpperCase(), profile, { ...labels, part: part => part === 'cap' ? turkish : part }).map(tile => tile.part)).toContain('cap');
    expect(t('screens.inv.search.none')).toBe('Sonuç yok');
  });
});
