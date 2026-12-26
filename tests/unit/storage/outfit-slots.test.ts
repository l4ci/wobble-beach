import { describe, expect, it } from 'vitest';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import { fromDocs, gateLevelItems, toDocs, validateCurrentDoc } from '../../../src/storage/sync-docs';
import { KEYS } from '../../../src/storage/keys';
import { newProfileStats } from '../../../src/profile/model';
import { ITEMS } from '../../../src/data/items';
import type { Outfit, Profile } from '../../../src/config/types';
import type { SyncDoc } from '../../../packages/shared/src/protocol';

/** Custom outfit slots of a profile (#2687): stored in the profile document, limited by the codec. */
const pirate: Outfit = { skin: { id: 'bumps', parts: ['cap', 'sunglasses'] }, color: 'Pink', ball: 'ball:snowball' };
const bare: Outfit = { skin: { id: 'plain', parts: [] }, color: 'Blau', ball: 'ball:logo' };
const owned = ['bumps', 'ball:logo', 'plain', 'cap', 'sunglasses', 'color:Pink', 'ball:snowball', 'color:Blau'];
const stored = (outfits?: unknown, inventory: string[] = owned): Record<string, unknown> => ({
  id: 'p', name: 'Ada', color: 'Blau', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory,
  ...(outfits === undefined ? {} : { outfits }),
});
const decode = (body: unknown): Profile => decodeProfiles(JSON.stringify([body]), null, () => 'new').profiles[0]!;
const doc = (body: unknown): SyncDoc => ({ key: 'profile:p', body, updatedAt: 5 });

describe('outfit slots in the profile document (#2687)', () => {
  it('keeps the slots through the local codec and the synced document, an empty slot between two used ones included', () => {
    const slots = [pirate, null, bare];
    expect(decode(stored(slots)).outfits).toEqual(slots);
    const [synced] = toDocs({ [KEYS.identities]: encodeProfiles([decode(stored(slots))]) }, 5);
    expect((synced!.body as Profile).outfits).toEqual(slots);
    expect((validateCurrentDoc(doc(stored(slots)))!.body as Profile).outfits).toEqual(slots);
    expect(decodeProfiles(fromDocs([synced!])[KEYS.identities]!, null, () => 'new').profiles[0]!.outfits).toEqual(slots);
  });

  it('writes no field for a profile without a used slot, so its bytes stay as before', () => {
    for (const none of [undefined, [], [null, null], 'x', { 0: pirate }]) {
      expect(encodeProfiles([decode(stored(none))]), JSON.stringify(none)).toBe(encodeProfiles([decode(stored())]));
      expect(JSON.stringify(validateCurrentDoc(doc(stored(none))))).toBe(JSON.stringify(validateCurrentDoc(doc(stored()))));
    }
    expect(encodeProfiles([decode(stored())])).not.toContain('outfits');
  });

  it('keeps 5 slots, and only known values in them', () => {
    expect(decode(stored(Array.from({ length: 400 }, () => pirate))).outfits).toHaveLength(5);
    const text = 'typed by a player';
    const [first, second] = decode(stored([{ ...pirate, name: text, skin: { id: 'bumps', parts: ['cap', text, 7, 'cap'], note: text } }, text])).outfits!;
    expect(first).toEqual({ ...pirate, skin: { id: 'bumps', parts: ['cap'] } });
    expect(second).toBeUndefined();
    const all = decode(stored([{ ...bare, skin: { id: 'bumps', parts: ITEMS.map(i => i.id) } }], [...owned, ...ITEMS.map(i => i.id)])).outfits![0]!;
    const slots = all.skin.parts.map(id => ITEMS.find(i => i.id === id)!.slot);
    expect(slots, 'one item for each place of the figure').toEqual([...new Set(slots)]);
  });

  it('drops what the profile does not own: a part goes, a head shape, colour or ball falls back to the free one', () => {
    const poor = ['bumps', 'ball:logo', 'cap'];
    expect(decode(stored([{ skin: { id: 'plain', parts: ['cap', 'sunglasses'] }, color: 'Pink', ball: 'ball:snowball' }], poor)).outfits)
      .toEqual([{ skin: { id: 'bumps', parts: ['cap'] }, color: 'Orange', ball: 'ball:logo' }]);
  });

  it('keeps the slots when the level gate takes an item, without that item', () => {
    const gated = ITEMS.find(i => i.level !== undefined && i.level > 10 && i.slot !== 'headShape' && i.slot !== 'hair')!;
    const outfit: Outfit = { ...bare, skin: { id: 'bumps', parts: [gated.id] } };
    const docs = [doc(stored([null, outfit, pirate], [...owned, gated.id])), { key: 'stats:p', body: newProfileStats(), updatedAt: 5 } as SyncDoc];
    expect((gateLevelItems(docs)[0]!.body as Profile).outfits).toEqual([null, { ...bare, skin: { id: 'bumps', parts: [] } }, pirate]);
  });
});
