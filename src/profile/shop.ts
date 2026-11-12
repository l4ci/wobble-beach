import { BALL_ITEMS } from '../data/balls';
import { FREE_ITEMS, ITEMS, ITEM_SLOT_ORDER, cosmeticById, type CosmeticItem } from '../data/items';
import type { Profile, ProfileStats } from '../config/types';

export type BuyStatus = { kind: 'owned' } | { kind: 'level'; level: number } | { kind: 'buyable' } | { kind: 'short'; missing: number };

/** Alles, was der Shop anbietet: der Katalog ohne die freien Items, nach Slot in `ITEM_SLOT_ORDER` gruppiert (Katalogreihenfolge innerhalb des Slots). */
export function shopItems(): CosmeticItem[] {
  return [...ITEM_SLOT_ORDER.flatMap((slot) => ITEMS.filter((i) => i.slot === slot && !FREE_ITEMS.includes(i.id) && i.level === undefined)), ...BALL_ITEMS.filter(i => !FREE_ITEMS.includes(i.id))];
}

function itemOrThrow(id: string): CosmeticItem {
  const item = cosmeticById(id);
  if (!item) throw new Error(`Unbekanntes Item: ${id}`);
  return item;
}

/** Kaufstatus eines Items für dieses Profil; Besitz geht vor Gold. */
export function buyStatus(p: Profile, st: ProfileStats, id: string): BuyStatus {
  const item = itemOrThrow(id), { price } = item;
  if (p.inventory.includes(id)) return { kind: 'owned' };
  if ('level' in item && item.level !== undefined) return { kind: 'level', level: item.level };
  return st.gold >= price ? { kind: 'buyable' } : { kind: 'short', missing: price - st.gold };
}

/** Kauf: zieht den Preis ab und legt das Item ins Inventar. Wirft ohne Änderung, wenn besessen oder zu wenig Gold. */
export function buy(p: Profile, st: ProfileStats, id: string): void {
  const status = buyStatus(p, st, id);
  if (status.kind === 'owned') throw new Error(`Item bereits besessen: ${id}`);
  if (status.kind === 'level') throw new Error(`Level-Item nicht kaufbar: ${id}`);
  if (status.kind === 'short') throw new Error(`Zu wenig Gold für ${id}: es fehlen ${status.missing}`);
  st.gold -= itemOrThrow(id).price;
  p.inventory.push(id);
}
