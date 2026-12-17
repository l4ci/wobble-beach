import { describe, expect, it } from 'vitest';
import type { SkinRef } from '../../../src/config/types';
import { buyBarFor, tapFor } from '../../../src/ui/screens/inventory-model';
import { tilesFor } from '../../../src/ui/screens/inventory';
import { priceOf } from '../../../src/data/rarity';

const prof = (skin: SkinRef, inventory: string[]) => ({ skin, inventory });
const capTile = (skin: SkinRef, inventory: string[]) => tilesFor('head-top', prof(skin, inventory)).find(t => t.part === 'cap')!;
/** The Random ball tile has no variants. */
const plainTile = (inventory: string[]) => tilesFor('ball', prof({ id: 'bumps', parts: [] }, inventory))[0];

describe('buyBarFor', () => {
  it('stays hidden with neither a trial item nor an open variant bar', () => {
    expect(buyBarFor(null, undefined)).toEqual({ hidden: true, actionId: null });
    expect(buyBarFor(null, plainTile(['bumps']))).toMatchObject({ hidden: true });
  });

  it('shows for a trial item and acts on it', () => {
    expect(buyBarFor('cap:gelb', undefined)).toEqual({ hidden: false, actionId: 'cap:gelb' });
  });

  it('keeps the row for an open variant bar and acts on the worn variant', () => {
    const tile = capTile({ id: 'bumps', parts: ['cap:rot'] }, ['bumps', 'cap:rot']);
    expect(buyBarFor(null, tile)).toEqual({ hidden: false, actionId: 'cap:rot' });
  });

  it('falls back to the first owned variant, then to the base item', () => {
    const owned = capTile({ id: 'bumps', parts: [] }, ['bumps', 'cap:gelb']);
    expect(buyBarFor(null, owned).actionId).toBe('cap:gelb');
    const none = capTile({ id: 'bumps', parts: [] }, ['bumps']);
    expect(buyBarFor(null, none).actionId).toBe(none.id);
  });

  it('acts on the trial item when it belongs to another part than the open bar', () => {
    const tile = capTile({ id: 'bumps', parts: [] }, ['bumps']);
    expect(buyBarFor('sunglasses', tile)).toMatchObject({ hidden: false, actionId: 'sunglasses' });
  });
});

describe('tapFor', () => {
  const tile = capTile({ id: 'bumps', parts: ['cap:rot'] }, ['bumps']);

  it('discards the trial on a tap of its tile, also when another variant is owned', () => {
    expect(tapFor(tile, undefined, 'cap:rot')).toEqual({ kind: 'clear' });
    expect(tapFor(tile, undefined, tile.id)).toEqual({ kind: 'clear' });
  });

  it('lets a variant dot decide for itself', () => {
    const gelb = tile.swatches.find(s => s.id === 'cap:gelb');
    expect(tapFor(tile, gelb, 'cap:rot')).toEqual({ kind: 'locked', id: 'cap:gelb', price: priceOf('cap:gelb') });
  });

  it('is the plain tap target without a trial item', () => {
    expect(tapFor(tile, undefined, null)).toEqual({ kind: 'clear' });
    expect(tapFor(capTile({ id: 'bumps', parts: [] }, ['bumps', 'cap:gelb']), undefined, null)).toEqual({ kind: 'preview', id: 'cap:gelb' });
  });
});
