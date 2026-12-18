import { expect, it } from 'vitest';
import { COSMETICS } from '../../../src/data/cosmetic-records';
import { COSMETIC_SETS, cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { cosmeticById, itemById } from '../../../src/data/items';
import { activeSeasons } from '../../../src/data/seasons';
import { setOffer } from '../../../src/profile/cosmetic-sets';
import { shopItems } from '../../../src/profile/shop';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { es } from '../../../src/i18n/lang/es';
import { it as italian } from '../../../src/i18n/lang/it';
import { pl } from '../../../src/i18n/lang/pl';
import { fr } from '../../../src/i18n/lang/fr';
import { tr } from '../../../src/i18n/lang/tr';
import { da } from '../../../src/i18n/lang/da';

const ids = ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'];

it('offers four Gingerbread items and one Holidays set only during Winter (#1856, #2611)', () => {
  console.log('Gingerbread acceptance measurements', {
    items: COSMETICS.filter(r => r.kind === 'part' && ids.includes(r.id)).length,
    sets: COSMETIC_SETS.filter(s => s.id === 'gingerbread').length,
    names: [de, en, es, italian, pl, fr, tr, da].map(lang =>
      [...ids.map(id => `screens.item.${id}`), 'screens.cosmeticSet.gingerbread']
        .filter(key => key in lang).length),
    christmasDays: Array.from({ length: 31 }, (_, i) => i + 1).filter(d => activeSeasons(2026, 12, d).includes('christmas')),
  });
  expect(ids.map(id => itemById(id)?.slot)).toEqual(['body', 'mouth', 'eyes', 'head-top']);
  expect(ids.map(id => itemById(id)?.season)).toEqual(Array(4).fill('winter'));
  // #1944: the set also brings the Winter Lebkuchen colour, after the four items.
  expect(cosmeticSetById('gingerbread')).toEqual({ id: 'gingerbread', category: 'holidays', items: [...ids, 'color:Lebkuchen'] });
  const set = cosmeticSetById('gingerbread')!;
  for (const [m, d, offered] of [[11, 30, false], [12, 1, true], [12, 26, true], [12, 27, true], [1, 15, true], [2, 28, true], [3, 1, false], [7, 15, false]] as const) {
    const seasons = activeSeasons(2026, m, d);
    const sold = shopItems(seasons).filter(i => ids.includes(i.id)).map(i => i.id);
    expect(sold.sort(), `${m}/${d}`).toEqual(offered ? [...ids].sort() : []);
    expect(setOffer([], set, seasons).offered, `${m}/${d}`).toBe(offered);
    expect(cosmeticById('color:Lebkuchen')?.season).toBe('winter');
  }
});

it('names the Gingerbread set and all its items in all eight languages (#1856)', () => {
  for (const lang of [de, en, es, italian, pl, fr, tr, da]) {
    for (const key of [...ids.map(id => `screens.item.${id}`), 'screens.cosmeticSet.gingerbread']) {
      expect((lang as Record<string, unknown>)[key], key).toBeTypeOf('string');
      expect((lang as Record<string, unknown>)[key], key).not.toBe('');
    }
  }
});
