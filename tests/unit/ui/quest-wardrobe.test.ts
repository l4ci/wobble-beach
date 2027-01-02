import { afterEach, describe, expect, it } from 'vitest';
import type { QuestInstance } from '../../../src/config/quests';
import type { Profile } from '../../../src/config/types';
import { BALL_ITEMS } from '../../../src/data/balls';
import { baseItemId, colorItemId, ITEMS } from '../../../src/data/items';
import { COLOR_NAMES } from '../../../src/data/colors';
import { LANGS, setLang } from '../../../src/i18n';
import { questInventory } from '../../../src/profile/quest-inventory';
import { DEFAULT_SKIN_REF } from '../../../src/render/skins/registry';
import { questWear } from '../../../src/ui/components/quest-help';
import { inventoryLabels } from '../../../src/ui/screens/inventory';
import { searchTiles, tileOfItem } from '../../../src/ui/screens/inventory-model';

const quest = (typeId: QuestInstance['typeId'], params: QuestInstance['params']): QuestInstance => ({ id: 'q', typeId, slot: 'B', target: 1, progress: 0, gold: 10, distinct: [], params });

/** The wardrobe's tile a quest selects, for a profile that owns `owned` only. */
function selected(owned: string, q: QuestInstance) {
  const wear = questWear(q)!;
  const tiles = searchTiles(wear.search, { skin: DEFAULT_SKIN_REF, inventory: [owned] }, inventoryLabels());
  return tileOfItem(tiles, wear.pick);
}

describe('a wear quest reaches its item in the wardrobe (#3313)', () => {
  afterEach(() => setLang('en'));

  it('every item, also one owned in another colour only, in every language', () => {
    // Every item once; in the other languages the last colour of each part stands for the part's name.
    const lastOfPart = [...new Map(ITEMS.map(item => [item.part, item])).values()];
    for (const lang of LANGS) {
      setLang(lang);
      for (const { id } of lang === 'en' ? ITEMS : lastOfPart) {
        // The quest draws from the owned items and names the base item (#2490).
        expect(questInventory({ inventory: [id] } as Profile).items).toContain(id);
        const tile = selected(id, quest('D06', { item: baseItemId(id) }));
        const owned = tile?.swatches.length ? tile.swatches.find(swatch => swatch.id === id)?.owned : tile?.owned;
        expect(owned, `${lang} ${id}`).toBe(true);
      }
    }
  }, 30_000);

  it('every ball and colour', () => {
    for (const { id } of BALL_ITEMS) expect(selected(id, quest('D07', { ball: id }))?.owned, id).toBe(true);
    for (const color of COLOR_NAMES) expect(selected(colorItemId(color), quest('D05', { color }))?.owned, color).toBe(true);
  });
});
