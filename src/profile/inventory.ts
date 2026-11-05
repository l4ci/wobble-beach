import { ballById, type BallId } from '../data/balls';
import { itemById, type ItemSlot } from '../data/items';
import { defaultSkinRef } from '../config/skin';
import type { Profile, SkinRef } from '../config/types';

const slotOf = (id: string): ItemSlot | undefined => itemById(id)?.slot;

/** Item-ID im Slot, den das Profil gerade trägt (Kopfform immer, Teile nur wenn gesetzt). */
export function equippedIn(skin: SkinRef, slot: ItemSlot): string | null {
  if (slot === 'headShape') return skin.id;
  return skin.parts.find((id) => slotOf(id) === slot) ?? null;
}

/** Neuer Skin mit dem Item; ersetzt, was im selben Slot saß. Prüft keinen Besitz (Vorschau); wirft bei unbekanntem Item. */
export function withItem(skin: SkinRef, itemId: string): SkinRef {
  const item = itemById(itemId);
  if (!item) throw new Error(`unknown item: ${itemId}`);
  if (item.slot === 'headShape') return { id: item.id, parts: [...skin.parts] };
  return { id: skin.id, parts: [...skin.parts.filter((id) => slotOf(id) !== item.slot), item.id] };
}

/** Wie `withItem`, aber nur für besessene Items. Wirft bei nicht besessenem oder unbekanntem Item. */
export function equip(p: Pick<Profile, 'skin' | 'inventory'>, itemId: string): SkinRef {
  if (!itemById(itemId) || !p.inventory.includes(itemId)) throw new Error(`not owned: ${itemId}`);
  return withItem(p.skin, itemId);
}

/** Neuer Skin ohne Item im Slot. Die Kopfform fällt auf den freien Standard zurück. */
export function unequip(p: Pick<Profile, 'skin'>, slot: ItemSlot): SkinRef {
  if (slot === 'headShape') return { id: defaultSkinRef().id, parts: [...p.skin.parts] };
  return { id: p.skin.id, parts: p.skin.parts.filter((id) => slotOf(id) !== slot) };
}

/** Resolve owned ball equipment without mutating the profile or player skin. */
export function equipBall(p: Pick<Profile, 'inventory'>, id: string): BallId {
  const ball = ballById(id);
  if (!ball || !p.inventory.includes(id)) throw new Error(`not owned: ${id}`);
  return ball.id;
}
