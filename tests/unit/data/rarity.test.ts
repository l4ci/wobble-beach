import { COLOR_NAMES } from '../../../src/data/colors';
import { COLOR_TIER, RARITIES, colorTierOf, gateLevelOf, setGateLevel } from '../../../src/data/rarity';
import { cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { COSMETICS, recordItemIds } from '../../../src/data/cosmetic-records';
import { saleCatalogue } from '../../../src/profile/shop';
import { describe, expect, it } from 'vitest';
import { BALL_ITEMS } from '../../../src/data/balls';
import { COLOR_ITEMS, FREE_ITEMS, ITEMS } from '../../../src/data/items';
import { buy, buyStatus } from '../../../src/profile/shop';
import { equip } from '../../../src/profile/inventory';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import type { Profile } from '../../../src/config/types';

const movedBodies = ['overalls', 'swimring', 'stripedswimsuit', 'lifevest', 'apron', 'boardshorts', 'volleyballjersey'];
const movedIds = COSMETICS.filter(r => movedBodies.includes(r.id)).flatMap(recordItemIds);

const catalog = [...ITEMS, ...BALL_ITEMS, ...COLOR_ITEMS];
const newerThan = (release: string | undefined, base: string): boolean => {
  if (!release) return false;
  const [x, y] = [release, base].map(v => v.split('.').map(Number));
  const at = x.findIndex((n, k) => n !== y[k]);
  return at >= 0 && x[at] > y[at];
};
const tier = (id: string): unknown => Reflect.get(catalog.find(i => i.id === id)!, 'rarity');

describe('rarity economy', () => {
  it('offers the new outfits across the four purchase levels and keeps an entry-level silhouette', () => {
    expect(gateLevelOf('scallophead')).toBe(1);
    expect(gateLevelOf('wavehead')).toBe(10);
    expect(['rallyclub', 'referee', 'sunsetdj', 'harbourkeeper', 'moonjelly']
      .map(id => setGateLevel(cosmeticSetById(id)!))).toEqual([1, 10, 10, 20, 30]);
    expect(['stareyes', 'hearteyes', 'pixeleyes', 'pixeleyes:lila'].map(gateLevelOf)).toEqual([1, 10, 20, 30]);
  });

  it('offers eight Pebble body families and at least six in every other shop category (#2316)', () => {
    const categories = ['head', 'hair', 'eyes', 'glasses', 'mouth', 'neck', 'body', 'ball', 'color'];
    const category = (r: typeof COSMETICS[number]) => r.kind !== 'part' ? r.kind
      : r.slot === 'head-top' || r.slot === 'headShape' ? 'head' : r.slot === 'eye-line' ? 'glasses' : r.slot;
    for (const cat of categories) {
      const families = COSMETICS.filter(r => category(r) === cat && r.rarity === 'pebble');
      expect(families.length, cat).toBeGreaterThanOrEqual(cat === 'body' ? 8 : 6);
    }
    expect(movedIds).toHaveLength(22);
    for (const id of movedIds) {
      expect(catalog.find(i => i.id === id), id).toMatchObject({ rarity: 'pebble', price: 60 });
    }
  });

  it('prices entry eyes at 20 and premium eyes in Shell, within the shown rarity band', () => {
    expect(catalog.find(i => i.id === 'roundeyes:blau')!.price).toBe(20);
    expect(tier('roundeyes:lila')).toBe('shell');
    expect(catalog.find(i => i.id === 'roundeyes:lila')!.price).toBeGreaterThanOrEqual(90);
    const bands = { pebble: [20, 80], shell: [90, 180], starfish: [200, 380], pearl: [400, 700] };
    for (const item of catalog) {
      const rarity = Reflect.get(item, 'rarity') as keyof typeof bands | undefined;
      if (FREE_ITEMS.includes(item.id) || ('level' in item && item.level !== undefined) || item.id === 'color:Gold') {
        expect(rarity, item.id).toBeUndefined();
      } else {
        expect(rarity, item.id).toBeDefined();
        const [min, max] = bands[rarity!];
        expect(item.price, item.id).toBeGreaterThanOrEqual(min!);
        expect(item.price, item.id).toBeLessThanOrEqual(max!);
      }
    }
    expect(catalog.find(i => i.id === 'color:Gold')!.price).toBe(1000);
  });

  it('prices Lila at 700, second only to Gold, and moves purple body colours to Pearl', () => {
    expect(catalog.find(i => i.id === 'color:Lila')!.price).toBe(700);
    expect(tier('color:Lila')).toBe('pearl');
    for (const name of ['Lavendel', 'Magenta', 'Beere']) {
      expect(tier(`color:${name}`)).toBe('pearl');
      expect(catalog.find(i => i.id === `color:${name}`)!.price).toBe(450);
    }
    expect(catalog.filter(i => i.id.startsWith('color:') && i.price > 700).map(i => i.id)).toEqual(['color:Gold']);
  });

  it('assigns a tier to every body colour and variant, including level gold', () => {
    for (const name of [...COLOR_NAMES, ...ITEMS.flatMap(i => i.id.includes(':') ? [i.id.split(':')[1]!] : []), 'base']) {
      expect(Object.hasOwn(COLOR_TIER, name), name).toBe(true);
      expect([1, 2, 3, 4, 5], name).toContain(COLOR_TIER[name]);
    }
    expect([COLOR_TIER.Gold, COLOR_TIER.Lila, COLOR_TIER.Schwarz, COLOR_TIER.Pink, COLOR_TIER.Rosa]).toEqual([1, 2, 3, 4, 5]);
  });

  it('never makes a higher colour tier cheaper within a part or across body colours', () => {
    const sold = saleCatalogue();
    const groups = COSMETICS.filter(r => r.kind === 'part').map(r => sold.filter(i => recordItemIds(r).includes(i.id)));
    groups.push(sold.filter(i => i.id.startsWith('color:')));
    for (const group of groups) for (const higher of group) for (const lower of group) {
      if (colorTierOf(higher.id) < colorTierOf(lower.id)) {
        expect(higher.price, `${higher.id} >= ${lower.id}`).toBeGreaterThanOrEqual(lower.price);
      }
    }
  });

  it('keeps every sold id inside its band in tens, at 20..1000, within the old total budget', () => {
    const sold = saleCatalogue();
    const prices = sold.map(i => i.price);
    expect(Math.min(...prices)).toBe(20);
    expect(Math.max(...prices)).toBe(1000);
    for (const item of sold) {
      expect(item.price % 10, item.id).toBe(0);
      if (item.id === 'color:Gold') continue;
      expect(item.rarity, item.id).toBeDefined();
      const band = RARITIES[item.rarity!];
      expect(item.price, item.id).toBeGreaterThanOrEqual(band.min);
      expect(item.price, item.id).toBeLessThanOrEqual(band.max);
    }
    // #1579 AC-6 bounds the repricing of the 598 ids sold through 0.22.0 to within 10 % of their old sum (76,090 gold);
    // items released later add to the catalogue at their band's price and are not part of that budget.
    const later = new Set(COSMETICS.filter(r => 'release' in r && newerThan(r.release, '0.22.0')).flatMap(recordItemIds));
    const repriced = sold.filter(i => !later.has(i.id));
    expect(repriced).toHaveLength(598);
    const total = repriced.reduce((n, i) => n + i.price, 0);
    expect(total).toBeGreaterThanOrEqual(68_481);
    expect(total).toBeLessThanOrEqual(83_699);
    expect(['roundeyes:blau', 'cap', 'roundeyes:lila', 'cap:lila', 'plain', 'goldchain:roségold', 'spacesuit', 'color:Lila', 'color:Gold']
      .map(id => sold.find(i => i.id === id)!.price)).toEqual([20, 60, 120, 160, 240, 260, 440, 700, 1000]);
  });

  it('preserves a save owning repriced items without charging or refunding gold on load or rejected repeat purchases', () => {
    const owned = ['cap', 'cap:lila', 'spacesuit', 'ball:white', 'color:Pink', 'color:Lila', ...movedIds];
    const p: Profile = { id: 'p1', name: 'Saved', color: 'Pink', device: 'auto', country: 'DE',
      skin: { id: 'bumps', parts: ['cap:lila', 'spacesuit'] }, ball: 'ball:white', ballEquipmentVersion: 2,
      inventory: [...FREE_ITEMS, ...owned] };
    const stats = { ...newProfileStats(), gold: 347, goldEarned: 900 };
    const saved = { profiles: encodeProfiles([p]), stats: JSON.stringify(stats) };
    const restored = decodeProfiles(saved.profiles, p.id, () => 'unused').profiles[0]!;
    const restoredStats = JSON.parse(saved.stats) as typeof stats;
    expect(restored).toEqual(p);
    for (const id of movedIds) expect(equip(restored, id).parts).toContain(id);
    for (const id of owned) {
      expect(buyStatus(restored, restoredStats, id)).toEqual({ kind: 'owned' });
      expect(() => buy(restored, restoredStats, id)).toThrow(/already owned/);
    }
    expect(restored).toEqual(p);
    expect(restoredStats).toEqual(stats);
    expect(JSON.parse(encodeProfiles([restored]))).toEqual(JSON.parse(saved.profiles));
  });
});
