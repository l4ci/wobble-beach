import { describe, expect, it } from 'vitest';
import { decodeProfiles, encodeProfiles, normProfile, unsupportedProfileSchema } from '../../../src/storage/profile-codec';
import { cosmeticById } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { buyStatus } from '../../../src/profile/shop';
import { ownedColors } from '../../../src/profile/colors';
import type { Profile, ProfileStats } from '../../../src/config/types';

const FREE_IDS = ['color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange'];
const NAMES = ['Orange', 'Blau', 'Grün', 'Pink', 'Gelb', 'Lila', 'Rot', 'Türkis', 'Weiß', 'Hellblau', 'Mint', 'Rosa', 'Koralle',
  'Gold', 'Dunkelgrün', 'Oliv', 'Navy', 'Beere', 'Braun', 'Grau', 'Schwarz',
  'Limette', 'Lavendel', 'Pfirsich', 'Bordeaux', 'Petrol', 'Sand', 'Magenta', 'Senf'];
const legacy = { id: 'p', name: 'Player', ball: 1, inventory: ['bumps', 'cap'] };
const v1 = { id: 'p', name: 'Player', ballEquipmentVersion: 1, ball: 'ball:swirl', inventory: ['bumps', 'ball:logo', 'cap', 'ball:swirl'] };
const decode = (p: unknown) => normProfile(p, () => 'new')!;

describe('474 colour save upgrade', () => {
  it('upgrades a legacy profile with a paid colour and still upgrades the numeric ball', () => {
    const p = decode({ ...legacy, color: 'Gold' });
    expect(p.ballEquipmentVersion).toBe(2);
    expect(p.color).toBe('Gold');
    expect(p.ball).toBe('ball:swirl');
    expect(p.inventory).toEqual(['bumps', 'ball:logo', ...FREE_IDS, 'cap', 'ball:swirl', 'color:Gold']);
  });
  it('grants the free five plus the current paid colour for version 1, without a ball grant', () => {
    const p = decode({ ...v1, color: 'Pink' });
    expect(p.ballEquipmentVersion).toBe(2);
    expect(p.inventory).toEqual(['bumps', 'ball:logo', ...FREE_IDS, 'cap', 'ball:swirl', 'color:Pink']);
  });
  it('grants exactly the free five for version 1 with a free colour', () => {
    const p = decode({ ...v1, color: 'Blau' });
    expect(p.color).toBe('Blau');
    expect(p.inventory).toEqual(['bumps', 'ball:logo', ...FREE_IDS, 'cap', 'ball:swirl']);
  });
  it('falls back to Orange for an unowned paid colour at version 2, without a grant', () => {
    const inventory = ['bumps', 'ball:logo', ...FREE_IDS, 'cap'];
    const p = decode({ ...v1, ballEquipmentVersion: 2, ball: 'ball:logo', color: 'Gold', inventory });
    expect(p.color).toBe('Orange');
    expect(p.inventory).toEqual(inventory);
  });
  it('falls back to Orange for a malformed colour at version 2, without a grant', () => {
    const inventory = ['bumps', 'ball:logo', ...FREE_IDS];
    const p = decode({ ...v1, ballEquipmentVersion: 2, ball: 'ball:logo', color: 'Kariert', inventory });
    expect(p.color).toBe('Orange');
    expect(p.inventory).toEqual(inventory);
  });
  it('keeps an owned paid colour at version 2', () => {
    const p = decode({ ...v1, ballEquipmentVersion: 2, color: 'Gold', inventory: ['bumps', 'ball:logo', 'color:Gold'] });
    expect(p.color).toBe('Gold');
  });
  it('rejects version 3 and reports it as an unsupported schema', () => {
    const raw = { ...v1, ballEquipmentVersion: 3, color: 'Rot' };
    expect(normProfile(raw, () => 'new')).toBeNull();
    expect(unsupportedProfileSchema(JSON.stringify([raw]))).toBe(true);
    expect(unsupportedProfileSchema(JSON.stringify([v1]))).toBe(false);
    expect(unsupportedProfileSchema(JSON.stringify([{ ...v1, ballEquipmentVersion: 2 }]))).toBe(false);
  });
  it('is idempotent and leaves identity, skin, ball and inventory order untouched', () => {
    const raw = { ...v1, color: 'Gold', country: 'DE', skin: { id: 'bumps', parts: ['cap'] } };
    const once = decode(raw);
    const again = decodeProfiles(encodeProfiles([once]), 'p', () => 'new').profiles[0];
    expect(again).toEqual(once);
    expect(encodeProfiles([again])).toBe(encodeProfiles([once]));
    expect(once).toMatchObject({ id: 'p', name: 'Player', ball: 'ball:swirl', skin: { id: 'bumps', parts: ['cap'] } });
    expect(Object.keys(once).sort()).toEqual(['ball', 'ballEquipmentVersion', 'color', 'country', 'device', 'id', 'inventory', 'name', 'skin']);
  });
  it('lists 29 colour items at the price rule', () => {
    const prices = NAMES.map(n => cosmeticById(`color:${n}`));
    expect(prices.every(i => !!i && 'kind' in i && i.kind === 'color')).toBe(true);
    expect(cosmeticById('color:Gold')).toMatchObject({ kind: 'color', color: 'Gold', price: priceOf('color:Gold') });
    expect(prices.filter(i => i?.price === 0)).toHaveLength(5);
    for (const id of ['color:Pink', 'color:Schwarz']) expect(cosmeticById(id)?.price, id).toBe(priceOf(id));
  });
  it('reports colour buy status like any cosmetic', () => {
    const p = decode({ ...v1, color: 'Rot' });
    const stats = (gold: number) => ({ gold }) as ProfileStats;
    expect(buyStatus(p, stats(0), 'color:Rot')).toEqual({ kind: 'owned' });
    expect(buyStatus(p, stats(cosmeticById('color:Pink')!.price - 1), 'color:Pink')).toEqual({ kind: 'short', missing: 1 });
    expect(buyStatus(p, stats(cosmeticById('color:Pink')!.price), 'color:Pink')).toEqual({ kind: 'buyable' });
    expect(buyStatus(p, stats(999), 'color:Gold')).toEqual({ kind: 'short', missing: 1 });
    expect(buyStatus(p, stats(1000), 'color:Gold')).toEqual({ kind: 'buyable' });
  });
  it('resolves owned colours in catalogue order, and the free five without a profile', () => {
    const p = { inventory: ['color:Gold', ...FREE_IDS] } as Profile;
    expect(ownedColors(p)).toEqual(['Rot', 'Orange', 'Gold', 'Gelb', 'Grün', 'Blau']);
    expect(ownedColors(null)).toEqual(['Rot', 'Orange', 'Gelb', 'Grün', 'Blau']);
  });
  it('round-trips a profile wearing a new colour', () => {
    const p = decode({ ...legacy, color: 'Senf', inventory: [...legacy.inventory, 'color:Senf'] });
    expect(p.color).toBe('Senf');
    const back = decodeProfiles(encodeProfiles([p]), 'p', () => 'new').profiles[0];
    expect(back.color).toBe('Senf');
    expect(back.inventory).toContain('color:Senf');
  });
});
