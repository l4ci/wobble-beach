import { ITEM_SLOT_ORDER, type ItemSlot } from '../data/items';

/** Wardrobe and shop categories: the item slots without `headShape` (head shapes sit under hair), plus ball and colour. */
export type CosmeticCategory = Exclude<ItemSlot, 'headShape'> | 'ball' | 'color';

/** Category that lists items of the slot. */
export const categoryOfSlot = (slot: ItemSlot): CosmeticCategory => slot === 'headShape' ? 'hair' : slot;

/** Item slots a category lists, in `ITEM_SLOT_ORDER` (hair: head shapes, then hair styles); none for ball and colour. */
export const slotsInCategory = (category: CosmeticCategory): ItemSlot[] => ITEM_SLOT_ORDER.filter(slot => categoryOfSlot(slot) === category);
