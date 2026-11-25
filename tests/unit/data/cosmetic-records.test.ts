import { describe, expect, it } from 'vitest';
import { COSMETICS, recordItemIds, type CosmeticRecord } from '../../../src/data/cosmetic-records';
import { COLOR_ITEMS, ITEMS, cosmeticById } from '../../../src/data/items';
import { BALL_IDS, BALL_ITEMS } from '../../../src/data/balls';
import { COLOR_NAMES, HAIR_TINTS } from '../../../src/data/colors';
import { rarityOf } from '../../../src/data/rarity';
import { RELEASES, releaseOf } from '../../../src/data/releases';
import { SEASON_IDS } from '../../../src/data/seasons';
import { PARTS } from '../../../src/render/skins/registry';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { EYE_STYLES } from '../../../src/render/skins/eyes';

const ids = COSMETICS.flatMap(recordItemIds);
const owner = new Map(COSMETICS.flatMap(r => recordItemIds(r).map(id => [id, r] as const)));
const partOf = (r: CosmeticRecord): string => r.id.split(':')[0]!;
const variantOf = (id: string): string | undefined => id.split(':')[1];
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
      const variant = variantOf(id);
      const tier = (r.kind === 'part' && variant !== undefined ? r.variantRarity?.[variant] : undefined) ?? r.rarity ?? null;
      expect(rarityOf(id), id).toBe(tier);
      const item = cosmeticById(id)!;
      expect(item.rarity, id).toBe(tier ?? undefined);
      expect(item.season, id).toBe(r.season);
      const release = r.kind === 'variant' ? owner.get(partOf(r))!.release : r.release;
      expect(releaseOf(item), id).toBe(release);
    }
  });

  it('give every priced item a listed release, and seasons are known', () => {
    const versions = RELEASES.map(r => r.version);
    for (const id of ids) {
      const item = cosmeticById(id)!;
      if (item.season !== undefined) expect(SEASON_IDS, id).toContain(item.season);
      if (item.price > 0) expect(versions, id).toContain(releaseOf(item));
    }
  });

  it('tint every variant; hair parts offer every hair tint', () => {
    for (const item of ITEMS) if (item.id !== item.part) expect(item.tint, item.id).toEqual({ fill: expect.any(String), edge: expect.any(String), ...(item.tint?.material ? { material: item.tint.material } : {}) });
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
