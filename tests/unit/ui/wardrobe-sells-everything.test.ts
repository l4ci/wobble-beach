import { describe, expect, it, vi } from 'vitest';
import { tapTarget, tilesFor } from '../../../src/ui/screens/inventory';
import { SEASON_IDS } from '../../../src/data/seasons';
import { categoryOfItem } from '../../../src/profile/categories';
import { buyStatus, saleCatalogue, seasonalShop, shopTabs } from '../../../src/profile/shop';
import type { Profile, ProfileStats } from '../../../src/config/types';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));

const profile = { skin: { id: 'bumps', parts: [] }, inventory: [] } as unknown as Profile;
const rich = { gold: 1_000_000 } as ProfileStats;

/** #1684 AC-3: the shop keeps only New, Seasonal and Sets, so every single item it sells must stay buyable elsewhere. */
describe('every item on sale stays buyable after the shop lost its category tabs', () => {
  const sale = saleCatalogue();
  it('covers the whole sale catalogue', () => expect(sale.length).toBeGreaterThan(500));

  it('sells every permanent item in the wardrobe: a locked tile or colour that buys it, with the preview on the character', () => {
    const missing: string[] = [];
    for (const item of sale.filter(i => !('season' in i && i.season))) {
      const tiles = tilesFor(categoryOfItem(item), profile);
      const target = tiles.flatMap(t => [tapTarget(t), ...t.swatches.map(s => tapTarget(t, s))]).find(x => x.kind === 'locked' && x.id === item.id);
      if (!target || buyStatus(profile, rich, item.id).kind !== 'buyable') missing.push(item.id);
    }
    expect(missing).toEqual([]);
  });

  it('sells every seasonal item on the Seasonal shop tab during its season (the wardrobe shows it only once owned, #1236)', () => {
    const missing: string[] = [];
    for (const item of sale.filter(i => 'season' in i && i.season)) {
      const season = (item as { season: (typeof SEASON_IDS)[number] }).season;
      const onTab = shopTabs([], [season]).includes(`seasonal:${season}`) && seasonalShop([season]).some(i => i.id === item.id);
      if (!onTab || buyStatus(profile, rich, item.id, [season]).kind !== 'buyable') missing.push(item.id);
    }
    expect(missing).toEqual([]);
  });
});
