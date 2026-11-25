import { describe, expect, it } from 'vitest';
import { COSMETICS, recordItemIds, type CosmeticRecord } from '../../../src/data/cosmetic-records';
import { COLOR_ITEMS, ITEMS, cosmeticById } from '../../../src/data/items';
import { BALL_IDS, BALL_ITEMS } from '../../../src/data/balls';
import { COLOR_NAMES, DEFAULT_COLOR, HAIR_TINTS, PALETTES } from '../../../src/data/colors';
import { rarityOf } from '../../../src/data/rarity';
import { RELEASES, compareRelease, releaseOf } from '../../../src/data/releases';
import { SEASON_IDS } from '../../../src/data/seasons';
import { PARTS } from '../../../src/render/skins/registry';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { EYE_STYLES } from '../../../src/render/skins/eyes';

const ids = COSMETICS.flatMap(recordItemIds);
const owner = new Map(COSMETICS.flatMap(r => recordItemIds(r).map(id => [id, r] as const)));
const partOf = (r: CosmeticRecord): string => r.id.split(':')[0]!;
const wearable = COSMETICS.filter(r => r.kind === 'part' || r.kind === 'variant');

describe('cosmetic records (#1431)', () => {
  it('stand for every catalogue item once, in catalogue order', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(ITEMS.filter(item => item.level === undefined).map(item => item.id)).toEqual(wearable.flatMap(recordItemIds));
    expect(COSMETICS.filter(r => r.kind === 'ball').map(r => r.id)).toEqual(BALL_IDS);
    expect(BALL_ITEMS.map(item => item.id)).toEqual(BALL_IDS);
    expect(COSMETICS.filter(r => r.kind === 'color').map(r => r.id)).toEqual(COLOR_NAMES.map(name => `color:${name}`));
    expect(COLOR_ITEMS.map(item => item.id)).toEqual(COLOR_NAMES.map(name => `color:${name}`));
  });

  it('are read by item id: rarity, season and release come from the record', () => {
    for (const id of ids) {
      const r = owner.get(id)!;
      const item = cosmeticById(id)!;
      expect(item.rarity, id).toBe(rarityOf(id) ?? undefined);
      expect(item.season, id).toBe(r.season);
      const release = r.kind === 'variant' ? owner.get(partOf(r))!.release : r.release;
      expect(releaseOf(item), id).toBe(release);
    }
  });

  // Literal anchors, not the rule of rarity.ts again: base tiers, variant overrides, the lone variant, balls, colours, unsold items.
  it.each([
    ['cap', 'pebble'], ['cap:rot', 'pebble'], ['cap:lila', 'shell'], ['sunglasses:weiß', 'shell'], ['pirate:lila', 'pearl'],
    ['wizard:gelb', 'pearl'], ['longhair:rosa', 'starfish'], ['monocle:roségold', 'starfish'], ['vampirecape', 'pearl'],
    ['santabeard', 'shell'], ['santabeard:rot', 'shell'], ['witchhat', 'shell'], ['plain', 'starfish'],
    ['ball:snowball', 'pebble'], ['ball:icecrystal', 'starfish'], ['color:Pink', 'pebble'], ['color:Navy', 'shell'], ['color:Raureif', 'starfish'],
    ['bumps', null], ['ball:logo', null], ['color:Rot', null], ['color:Gold', null], ['cap:gold', null], ['cap:nope', null], ['nosuchitem', null],
  ] as const)('%s has rarity %s', (id, tier) => {
    expect(rarityOf(id)).toBe(tier);
  });

  it('lists releases oldest first', () => {
    const versions = RELEASES.map(r => r.version);
    expect(versions.length).toBeGreaterThan(1);
    for (let i = 1; i < versions.length; i++) expect(compareRelease(versions[i - 1]!, versions[i]!), versions[i]).toBeLessThan(0);
  });

  it('give every priced item a listed release, and seasons are known', () => {
    const versions = RELEASES.map(r => r.version);
    for (const id of ids) {
      const item = cosmeticById(id)!;
      if (item.season !== undefined) expect(SEASON_IDS, id).toContain(item.season);
      if (item.price > 0) expect(versions, id).toContain(releaseOf(item));
    }
  });

  // An unknown variant name falls back to the default palette (`tintOf` in items.ts); no listed variant may land there.
  it('tint every variant from its table or a player palette; hair parts offer every hair tint', () => {
    const fallback = PALETTES[DEFAULT_COLOR];
    for (const item of ITEMS) {
      if (item.id === item.part || item.level !== undefined) continue;
      expect(item.tint, item.id).toBeDefined();
      expect([item.tint!.fill, item.tint!.edge], item.id).not.toEqual([fallback.base, fallback.line]);
    }
    for (const r of COSMETICS) if (r.kind === 'part' && r.tints === 'hair') expect(r.variants, r.id).toEqual(Object.keys(HAIR_TINTS));
  });

  it('have a drawing for every part, and every overlay drawing has a record', () => {
    const overlays = new Set(wearable.filter(r => r.slot !== 'headShape' && r.slot !== 'eyes').map(partOf));
    expect(Object.keys(PARTS).sort()).toEqual([...overlays].sort());
    for (const r of wearable) {
      if (r.slot === 'headShape') expect(HEAD_SHAPES, r.id).toHaveProperty(r.id);
      else if (r.slot === 'eyes') expect(EYE_STYLES, r.id).toHaveProperty(partOf(r));
      else expect(PARTS[partOf(r)]!.anchor, r.id).toBe(r.slot);
    }
  });
});
