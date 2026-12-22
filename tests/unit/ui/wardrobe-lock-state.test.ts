import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { gateLevelOf, priceOf } from '../../../src/data/rarity';
import { setLang, t } from '../../../src/i18n';
import { thresholdFor } from '../../../src/profile/level';
import { newProfileStats } from '../../../src/profile/model';
import type { InventoryFacts, InventoryLabels } from '../../../src/ui/contracts/inventory';
import { variantSwatchHtml, type VariantSwatch } from '../../../src/ui/cosmetic-tiles';
import { inventoryView } from '../../../src/ui/screens/inventory-model';

/** Items that are not owned show in full colour; their lock line says whether they can be bought now (#2804). */
const labels: InventoryLabels = { random: 'Random', item: id => id, part: part => part, color: name => name, gold: n => `${n}` };
const profile: Profile = {
  id: 'p1', name: 'Ada', country: 'DE', device: 'wasd', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2,
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'cap:rot', 'ball:logo'],
};
const view = (stats: { gold: number; xp: number }, over: Partial<InventoryFacts> = {}) =>
  inventoryView({ profile, stats: { ...newProfileStats(), ...stats }, category: 'color', picked: null, preview: null, ...over }, labels);
const statusOf = (v: ReturnType<typeof view>, part: string) => v.tiles.find(tile => tile.part === part)?.status;
const rich = { gold: 100_000, xp: thresholdFor(30) };

beforeEach(() => setLang('en'));
afterEach(() => setLang('de'));

describe('buy status of wardrobe tiles', () => {
  it('tells a tile that can be bought from one that is too expensive', () => {
    expect(statusOf(view(rich), 'Pink')).toEqual({ kind: 'buyable' });
    expect(statusOf(view({ ...rich, gold: 0 }), 'Pink')).toEqual({ kind: 'short', missing: priceOf('color:Pink') });
  });
  it('names the level of a tile whose rarity is still locked', () => {
    const gated = view(rich).tiles.find(tile => !tile.owned && gateLevelOf(tile.id) !== null)!;
    expect(statusOf(view({ ...rich, xp: 0 }), gated.part)).toEqual({ kind: 'level', level: gateLevelOf(gated.id) });
  });
  it('gives owned tiles and Random no status', () => {
    expect(view(rich).tiles.filter(tile => tile.owned && tile.status)).toEqual([]);
    expect(view(rich).tiles.filter(tile => !tile.owned && !tile.status)).toEqual([]);
  });
  it('gives each colour of the purchase bar its own status', () => {
    const { variants } = view(rich, { category: 'head-top', picked: 'cap' });
    expect(variants?.find(w => w.id === 'cap:rot')?.status).toBeUndefined();
    expect(variants?.find(w => w.id === 'cap:gelb')?.status).toEqual({ kind: 'buyable' });
    expect(variants?.find(w => w.id === 'cap:gold')?.status?.kind).toBe('level');
  });
});

describe('lock line of a colour circle', () => {
  const swatch = (lock?: VariantSwatch['lock']) => variantSwatchHtml({ part: 'cap', id: 'cap:gelb', on: false, label: 'Cap', lock });
  it('marks only a colour that can be bought now with the price tag', () => {
    expect(swatch({ status: { kind: 'buyable' }, price: 40 })).toMatch(/<small class="buyable"[^>]*><svg.*<\/svg> 40<\/small>/);
    expect(swatch({ status: { kind: 'short', missing: 10 }, price: 40 })).toMatch(/<small aria-hidden="true"><svg.*<\/svg> 40<\/small>/);
  });
  it('shows the level instead of a price the player cannot pay yet', () => {
    const html = swatch({ status: { kind: 'level', level: 12 }, price: 40 });
    expect(html).toContain(t('screens.inv.levelLocked', { n: 12 }));
    expect(html).not.toContain(' 40<');
  });
  it('swaps the lock for the clock out of season', () => {
    const icon = (html: string) => /<svg.*<\/svg>/.exec(html)![0];
    const season = swatch({ status: { kind: 'season', season: 'christmas' }, price: 40 });
    expect(icon(season)).not.toBe(icon(swatch({ status: { kind: 'short', missing: 1 }, price: 40 })));
    expect(season).not.toContain('buyable');
  });
  it('leaves an owned colour without a line', () => {
    expect(swatch()).not.toContain('<small');
  });
});
