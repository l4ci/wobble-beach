import { describe, expect, it } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import type { InventoryFacts, InventoryLabels } from '../../../src/ui/contracts/inventory';
import { inventoryView, tapFor, tapTarget } from '../../../src/ui/screens/inventory-model';

const labels: InventoryLabels = {
  random: 'Random', item: id => `Item ${id}`, part: part => `Part ${part}`,
  color: name => `Colour ${name}`, gold: n => `${n} gold`,
};
const profile = (): Profile => ({
  id: 'p1', name: 'Ada', country: 'DE', device: 'wasd', color: 'Blau', ball: 'ball:logo', ballEquipmentVersion: 2,
  skin: { id: 'bumps', parts: ['cap:rot'] }, inventory: ['bumps', 'cap:rot', 'cap:gelb', 'ball:logo', 'ball:white'],
});
const facts = (over: Partial<InventoryFacts> = {}): InventoryFacts => ({
  profile: profile(), stats: { ...newProfileStats(), gold: 500 }, category: 'head-top', picked: null, preview: null, ...over,
});
const view = (over: Partial<InventoryFacts> = {}) => inventoryView(facts(over), labels);

describe('wardrobe: selecting an owned item previews only (#1237)', () => {
  it('an owned variant dot or tile that is not worn yields a preview, never an immediate equip', () => {
    const cap = view({ picked: 'cap' }).tiles.find(t => t.part === 'cap')!;
    const yellow = cap.swatches.find(w => w.id === 'cap:gelb')!;
    expect(yellow.owned && !yellow.on).toBe(true);
    expect(tapTarget(cap, yellow)).toEqual({ kind: 'preview', id: 'cap:gelb' });
    expect(tapFor(cap, yellow, null)).toEqual({ kind: 'preview', id: 'cap:gelb' });
  });
  it('shows Equip for an owned, not yet worn item and keeps the saved outfit', () => {
    const p = profile();
    const result = inventoryView(facts({ profile: p, picked: 'cap', preview: 'cap:gelb' }), labels);
    expect(result.buyBar).toMatchObject({ actionId: 'cap:gelb', status: { kind: 'owned' }, action: 'equip', disabled: false, cancelVisible: true });
    expect(p.skin.parts).toEqual(['cap:rot']);
  });
  it('shows a disabled Equipped state for the worn item', () => {
    expect(view({ picked: 'cap' }).buyBar).toMatchObject({ actionId: 'cap:rot', action: 'equipped', disabled: true });
    expect(view({ picked: 'cap', preview: 'cap:rot' }).buyBar).toMatchObject({ action: 'equipped', disabled: true });
  });
  it('treats an owned ball as equipped only when it is the saved ball', () => {
    expect(view({ category: 'ball', preview: 'ball:white' }).buyBar).toMatchObject({ action: 'equip', disabled: false });
    expect(view({ category: 'ball', preview: 'ball:logo' }).buyBar).toMatchObject({ action: 'equipped', disabled: true });
  });
  it('keeps buy actions for items that are not owned', () => {
    expect(view({ preview: 'sunglasses' }).buyBar).toMatchObject({ action: 'buy', disabled: false });
    expect(view({ preview: 'sunglasses', stats: { ...newProfileStats(), gold: 1 } }).buyBar).toMatchObject({ action: 'blocked', disabled: true });
  });
});
