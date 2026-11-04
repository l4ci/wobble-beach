import { defaultSkinRef } from '../config/skin';
import type { SkinRef } from '../config/types';
import { ITEMS, normSkinRef, type ItemSlot } from '../data/items';
import { randomName } from '../data/names';
import type { Rng } from '../sim/rng';
import { withItem } from './inventory';

export interface BotIdentity { name: string; skin: SkinRef }

const EXTRA_SLOTS: readonly ItemSlot[] = ['hair', 'head-top', 'eye-line', 'mouth', 'neck', 'body'];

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
