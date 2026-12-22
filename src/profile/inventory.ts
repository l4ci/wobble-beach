import { BALL_IDS, DEFAULT_BALL, ballById, type BallId } from '../data/balls';
import { colorOfItem, exclusiveHead, itemById, type ItemSlot } from '../data/items';
import { defaultSkinRef } from '../config/skin';
import type { Profile, SkinRef } from '../config/types';
import type { ColorName } from '../data/colors';
import { ownedColors } from './colors';
import { cosmeticSetById } from '../data/cosmetic-sets';
import { setLoadoutIds } from './cosmetic-sets';

const slotOf = (id: string): ItemSlot | undefined => itemById(id)?.slot;

/** Item id in the slot the profile currently wears (head shape always, parts only when set). */
export function equippedIn(skin: SkinRef, slot: ItemSlot): string | null {
  if (slot === 'headShape') return skin.id;
  return skin.parts.find((id) => slotOf(id) === slot) ?? null;
}

/** Item the profile counts as worn in the slot: `equippedIn` with the hair/head exclusion of `withItem` applied. Hair sits on the default head, so no head shape counts as worn while hair is worn. */
export function wornIn(skin: SkinRef, slot: ItemSlot): string | null {
  if (slot === 'headShape' && equippedIn(skin, 'hair') !== null) return null;
  return equippedIn(skin, slot);
}

/** New skin with the item; replaces what sat in the same slot. Hair and head shape exclude each other: hair sets the default head, a head shape removes the hair. Checks no ownership (preview); throws on an unknown item. */
export function withItem(skin: SkinRef, itemId: string): SkinRef {
  const item = itemById(itemId);
  if (!item) throw new Error(`unknown item: ${itemId}`);
  if (item.slot === 'headShape') return { id: item.id, parts: skin.parts.filter((id) => slotOf(id) !== 'hair') };
  return exclusiveHead({ id: skin.id, parts: [...skin.parts.filter((id) => slotOf(id) !== item.slot), item.id] });
}

/** Like `withItem`, but only for owned items. Throws on an unowned or unknown item. */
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

/** New skin without an item in the slot. The head shape falls back to the free default. */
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

/**
 * Wears an owned item on the profile: writes its colour, ball or skin and clears the Random flag of that kind (#2784). Game and UI library
 * both wear through here and `wearSet`; saving, sound and redraw stay with the caller. Returns what changed: null for an unowned colour,
 * which stays unworn. Throws on an unowned ball or part and on an unknown item.
 */
export function wearItem(p: Profile, id: string): 'color' | 'ball' | 'skin' | null {
  const color = colorOfItem(id);
  if (color) {
    if (!ownedColors(p).includes(color)) return null;
    p.color = color; delete p.colorRandom;
    return 'color';
  }
  if (ballById(id)) { p.ball = equipBall(p, id); delete p.ballRandom; return 'ball'; }
  p.skin = equip(p, id);
  return 'skin';
}

/** Wears the owned part of a set on the profile (see `equipSet`); a colour or ball it brings clears that Random flag. Returns what the set wears. */
export function wearSet(p: Profile, setId: string): ReturnType<typeof equipSet> {
  const loadout = equipSet(p, setId);
  p.skin = loadout.skin;
  if (loadout.color) { p.color = loadout.color; delete p.colorRandom; }
  if (loadout.ball) { p.ball = loadout.ball; delete p.ballRandom; }
  return loadout;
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
