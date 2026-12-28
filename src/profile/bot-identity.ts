import { defaultSkinRef } from '../config/skin';
import type { SkinRef } from '../config/types';
import { cosmeticSetById } from '../data/cosmetic-sets';
import { ITEMS, normSkinRef, type ItemSlot } from '../data/items';
import { randomName } from '../data/names';
import { seededRng, type Rng, type SeededRng } from '../sim/rng';
import { equipSet, withItem } from './inventory';

export interface BotIdentity { name: string; skin: SkinRef }

const EXTRA_SLOTS: readonly ItemSlot[] = ['hair', 'head-top', 'eye-line', 'mouth', 'neck', 'body'];

/** The bots a host will meet, in order, from one cosmetic stream. */
export interface BotStream {
  next(): BotIdentity;
  /** Reads ahead on a copy of the stream: each call returns a reader of what the coming `next` calls return, and takes nothing (#2648). */
  ahead(): () => BotIdentity;
}
/**
 * `weekSets`: the sets of the running theme week (#2950). A bot then wears one of them in place of its random parts, never the one
 * of the bot before it, so the two of one match differ. Its name comes from the same draws; on any other day no draw changes.
 */
export function createBotStream(rng: SeededRng, weekSets: () => readonly string[] = () => []): BotStream {
  const draw = (from: Rng, before: { set?: string }): BotIdentity => {
    const bot = createBotIdentity(from), sets = weekSets();
    if (!sets.length) return bot;
    const others = sets.filter(id => id !== before.set), choice = others.length ? others : sets;
    const id = before.set = choice[Math.floor(from.next() * choice.length)];
    return { ...bot, skin: normSkinRef(equipSet({ inventory: [...cosmeticSetById(id)!.items] }, id).skin) };
  };
  const worn: { set?: string } = {};
  return {
    next: () => draw(rng, worn),
    ahead: () => { const copy = seededRng(rng.state()), before = { ...worn }; return () => draw(copy, before); },
  };
}

/** Generates presentation data with its own caller-provided RNG; no profile ownership is required. */
export function createBotIdentity(rng: Rng): BotIdentity {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(rng.next() * values.length)];
  const itemFor = (slot: ItemSlot): string => pick(ITEMS.filter(item => item.slot === slot)).id;
  const name = randomName(() => rng.next());
  let skin = withItem(defaultSkinRef(), itemFor('headShape'));
  skin = withItem(skin, itemFor('eyes'));

  const slots = [...EXTRA_SLOTS];
  const count = 2 + Math.floor(rng.next() * 2);
  for (let i = 0; i < count; i++) {
    // Sampling without replacement also terminates for a constant RNG.
    const slot = slots.splice(Math.floor(rng.next() * slots.length), 1)[0];
    skin = withItem(skin, itemFor(slot));
  }
  return { name, skin: normSkinRef(skin) };
}
