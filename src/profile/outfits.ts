import { DEFAULT_BALL, ballById } from '../data/balls';
import { COLOR_NAMES, FREE_COLORS } from '../data/colors';
import { colorItemId, exclusiveHead, itemById, validSkinRef } from '../data/items';
import { defaultSkinRef } from '../config/skin';
import type { Outfit, Profile } from '../config/types';

/** Custom outfit sets (#2687): the player's own looks, kept in fixed slots of the profile. */
export const OUTFIT_SLOTS = 5;

type Worn = Pick<Profile, 'skin' | 'color' | 'ball'>;
type Slots = Profile['outfits'];

/** The outfit without anything the inventory lacks: a part goes, the head shape, colour and ball fall back to the free default. One item for each place. */
export function ownedOutfit(o: Outfit, inventory: readonly string[]): Outfit {
  const used = new Set<string>();
  const valid = validSkinRef(o.skin);
  const parts = valid.parts.filter(id => {
    const slot = itemById(id)!.slot;
    return inventory.includes(id) && !used.has(slot) && !!used.add(slot);
  });
  return {
    skin: exclusiveHead({ id: inventory.includes(valid.id) ? valid.id : defaultSkinRef().id, parts }),
    color: FREE_COLORS.includes(o.color) || inventory.includes(colorItemId(o.color)) ? o.color : 'Orange',
    ball: inventory.includes(o.ball) ? o.ball : DEFAULT_BALL,
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readOutfit(raw: unknown, inventory: readonly string[]): Outfit | null {
  if (!isRecord(raw) || !isRecord(raw.skin)) return null;
  const { id, parts } = raw.skin, { color, ball } = raw;
  return ownedOutfit({
    skin: { id: typeof id === 'string' ? id : defaultSkinRef().id, parts: Array.isArray(parts) ? parts.filter((x): x is string => typeof x === 'string') : [] },
    color: COLOR_NAMES.find(name => name === color) ?? 'Orange',
    ball: typeof ball === 'string' && ballById(ball)?.id || DEFAULT_BALL,
  }, inventory);
}

/** Stored slots as the game holds them: at most `OUTFIT_SLOTS`, only catalogue ids the profile owns, no trailing empty slot. Undefined when none is used, so such a save keeps its bytes. */
export function readOutfits(raw: unknown, inventory: readonly string[]): Slots {
  if (!Array.isArray(raw)) return undefined;
  const slots = raw.slice(0, OUTFIT_SLOTS).map(o => readOutfit(o, inventory));
  while (slots.length && slots.at(-1) === null) slots.pop();
  return slots.length ? slots : undefined;
}

/** What the profile wears now, as an outfit; with a Random flag the concrete colour and ball of this moment. */
export const wornOutfit = (p: Worn): Outfit => ({ skin: { id: exclusiveHead(p.skin).id, parts: [...p.skin.parts] }, color: p.color, ball: p.ball });

/** The slots with `outfit` in slot `index`; the other slots stay. Does not change the input. */
export function withOutfit(slots: Slots, index: number, outfit: Outfit): NonNullable<Slots> {
  if (!Number.isInteger(index) || index < 0 || index >= OUTFIT_SLOTS) throw new Error(`no outfit slot: ${index}`);
  return Array.from({ length: Math.max(slots?.length ?? 0, index + 1) }, (_, i) => i === index ? outfit : slots?.[i] ?? null);
}

/** Saves the worn outfit into a slot of the profile. */
export function saveOutfit(p: Profile, index: number): void { p.outfits = withOutfit(p.outfits, index, wornOutfit(p)); }

/** Wears a saved outfit as a whole: a place it left empty becomes empty, and its colour and ball end Random. False for an empty slot. */
export function wearOutfit(p: Profile, index: number): boolean {
  const saved = p.outfits?.[index]; if (!saved) return false;
  const { skin, color, ball } = ownedOutfit(saved, p.inventory);
  p.skin = skin; p.color = color; p.ball = ball;
  delete p.colorRandom; delete p.ballRandom;
  return true;
}

/** Item ids of the outfit for its picture: head shape, parts, colour, ball. */
export const outfitItems = (o: Outfit): string[] => [o.skin.id, ...o.skin.parts, colorItemId(o.color), o.ball];

/** Whether the profile wears exactly this outfit; a Random colour or ball is no concrete one. */
export function wearsOutfit(p: Worn & Pick<Profile, 'colorRandom' | 'ballRandom'>, o: Outfit): boolean {
  if (p.colorRandom || p.ballRandom) return false;
  const worn = outfitItems(wornOutfit(p)), saved = outfitItems(o);
  return worn.length === saved.length && saved.every(id => worn.includes(id));
}
