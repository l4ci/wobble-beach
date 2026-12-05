import { BALL_IDS, DEFAULT_BALL, ballById, type BallId } from '../data/balls';
import { exclusiveHead, itemById, type ItemSlot } from '../data/items';
import { defaultSkinRef } from '../config/skin';
import type { Profile, SkinRef } from '../config/types';
import type { ColorName } from '../data/colors';
import { ownedColors } from './colors';
import { cosmeticSetById } from '../data/cosmetic-sets';
import { setLoadoutIds } from './cosmetic-sets';

const slotOf = (id: string): ItemSlot | undefined => itemById(id)?.slot;

/** Item-ID im Slot, den das Profil gerade trägt (Kopfform immer, Teile nur wenn gesetzt). */
export function equippedIn(skin: SkinRef, slot: ItemSlot): string | null {
  if (slot === 'headShape') return skin.id;
  return skin.parts.find((id) => slotOf(id) === slot) ?? null;
}

/** Item the profile counts as worn in the slot: `equippedIn` with the hair/head exclusion of `withItem` applied. Hair sits on the default head, so no head shape counts as worn while hair is worn. */
export function wornIn(skin: SkinRef, slot: ItemSlot): string | null {
  if (slot === 'headShape' && equippedIn(skin, 'hair') !== null) return null;
  return equippedIn(skin, slot);
}

/** Neuer Skin mit dem Item; ersetzt, was im selben Slot saß. Haar und Kopfform schließen sich aus: Haar setzt den Standardkopf, eine Kopfform entfernt das Haar. Prüft keinen Besitz (Vorschau); wirft bei unbekanntem Item. */
export function withItem(skin: SkinRef, itemId: string): SkinRef {
  const item = itemById(itemId);
  if (!item) throw new Error(`unknown item: ${itemId}`);
  if (item.slot === 'headShape') return { id: item.id, parts: skin.parts.filter((id) => slotOf(id) !== 'hair') };
  return exclusiveHead({ id: skin.id, parts: [...skin.parts.filter((id) => slotOf(id) !== item.slot), item.id] });
}

/** Wie `withItem`, aber nur für besessene Items. Wirft bei nicht besessenem oder unbekanntem Item. */
export function equip(p: Pick<Profile, 'skin' | 'inventory'>, itemId: string): SkinRef {
  if (!itemById(itemId) || !p.inventory.includes(itemId)) throw new Error(`not owned: ${itemId}`);
  return withItem(p.skin, itemId);
}

/** Owned set equipment over the default skin (#1974): slots the set does not cover, or covers with an unowned part, go back to their default. Absent colour/ball choices stay as they are. Does not mutate the profile. */
export function equipSet(p: Pick<Profile, 'inventory'>, setId: string): { skin: SkinRef; color?: ColorName; ball?: BallId } {
  const set = cosmeticSetById(setId);
  if (!set) throw new Error(`unknown set: ${setId}`);
  const owned = setLoadoutIds({ items: set.items.filter(id => p.inventory.includes(id)) });
  return {
    skin: owned.parts.reduce(withItem, defaultSkinRef()),
    ...(owned.color ? { color: owned.color } : {}),
    ...(owned.ball ? { ball: owned.ball } : {}),
  };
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

/** Balls the profile owns: bought ones plus the free default. */
export function ownedBalls(p: Pick<Profile, 'inventory'>): BallId[] {
  return BALL_IDS.filter(id => id === DEFAULT_BALL || p.inventory.includes(id));
}

/** Draws a new owned ball or colour for the Random option; avoids the current pick when there is a choice. `rand` is a `[0,1)` source. */
export function rerollPick(p: Pick<Profile, 'inventory' | 'ball' | 'color'>, kind: 'ball', rand: () => number): BallId;
export function rerollPick(p: Pick<Profile, 'inventory' | 'ball' | 'color'>, kind: 'color', rand: () => number): ColorName;
export function rerollPick(p: Pick<Profile, 'inventory' | 'ball' | 'color'>, kind: 'ball' | 'color', rand: () => number): BallId | ColorName {
  const pool: (BallId | ColorName)[] = kind === 'ball' ? ownedBalls(p) : ownedColors(p as Profile);
  const current = kind === 'ball' ? p.ball : p.color;
  const choices = pool.length > 1 ? pool.filter(x => x !== current) : pool;
  return choices[Math.min(choices.length - 1, Math.floor(rand() * choices.length))];
}
