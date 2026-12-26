import { defaultSkinRef } from '../config/skin';
import type { InputPreferences, Outfit, Profile, ProfileStats, SkinRef } from '../config/types';
import { ownedColors } from './colors';
import { inputKey } from './input-selection';
import { ownedBalls } from './inventory';
import { OUTFIT_SLOTS, ownedOutfit, withOutfit } from './outfits';

/** The part of a save the menu holds in memory and an incoming account save replaces. */
export interface HeldSave { profiles: Profile[]; activeId: string | null; stats: Record<string, ProfileStats> }
/** What `carryEdits` put on top of the incoming save: the active profile, and what must be saved once writes are open again (`stats`: profiles created in the window). */
export interface CarriedEdits { activeId: string | null; profiles: boolean; stats: string[] }

/** Detached copy: the state at the start of the load window, against which the player's edits in the window are read. */
export const holdSave = (s: HeldSave): HeldSave => structuredClone(s);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameSkin = (a: SkinRef, b: SkinRef): boolean => a.id === b.id && a.parts.length === b.parts.length && a.parts.every((id, i) => id === b.parts[i]);
const ownsSkin = (skin: SkinRef, inventory: readonly string[]): boolean =>
  (skin.id === defaultSkinRef().id || inventory.includes(skin.id)) && skin.parts.every(id => inventory.includes(id));

/**
 * Three-way merge for edits made while an incoming account save loads (#2660). `base` is the copy taken when the load
 * started, `mine` the menu state now, `theirs` the loaded save; `theirs` is changed in place and stays the result.
 *
 * The incoming save is the ground: a value moves from `mine` only where the player changed it after `base`, so nothing
 * that was already in memory before the window (and may be older than the incoming save) can reach `theirs`.
 * - Name, country, device, colour, ball, skin, the random flags and the active profile: the player's edit wins for that
 *   one field. A look the merged inventory does not own stays as the incoming save has it.
 * - Outfit slots (#2687): each slot the player saved in the window wins; the others stay as the incoming save has them. A slot
 *   that looked empty but is used in the incoming save keeps its set: the new one takes the first free slot, or is dropped when none is left.
 * - Inventory only grows. Items added in the window are kept only when the profile's stats did not change in the window:
 *   nothing was paid on this device (the server booked the item, or it was free). A purchase paid from local gold is
 *   left out with its look, as before #2660: the incoming gold is never touched, so nothing is paid twice or half saved.
 * - A profile created in the window is added with its stats. A profile deleted in the window stays: the incoming save
 *   may hold newer progress for it. A profile the incoming save no longer has is not brought back.
 * - Stats, streaks and quest state always come from the incoming save.
 *
 * The edits are read as a difference of the menu state, so a write the app itself made in the window (a random pick
 * drawn again, items mirrored from the server) counts like the player's; each would give the same result right after the load.
 */
export function carryEdits(base: HeldSave, mine: HeldSave, theirs: HeldSave): CarriedEdits {
  const out: CarriedEdits = { activeId: theirs.activeId, profiles: false, stats: [] };
  for (const m of mine.profiles) {
    const b = base.profiles.find(p => p.id === m.id), t = theirs.profiles.find(p => p.id === m.id);
    if (!b) {
      if (t) continue;
      theirs.profiles.push(m); out.profiles = true;
      const st = mine.stats[m.id];
      if (st) { theirs.stats[m.id] = st; out.stats.push(m.id); }
      continue;
    }
    if (!t) continue;
    const added = m.inventory.filter(id => !b.inventory.includes(id) && !t.inventory.includes(id));
    if (added.length) {
      if (same(base.stats[m.id], mine.stats[m.id])) { t.inventory.push(...added); out.profiles = true; }
    }
    if (m.name !== b.name) { t.name = m.name; out.profiles = true; }
    if (m.country !== b.country) { t.country = m.country; out.profiles = true; }
    if (m.device !== b.device) { t.device = m.device; out.profiles = true; }
    if (m.color !== b.color && ownedColors(t).includes(m.color)) { t.color = m.color; out.profiles = true; }
    if (m.colorRandom !== b.colorRandom) { if (m.colorRandom) t.colorRandom = true; else delete t.colorRandom; out.profiles = true; }
    if (m.ball !== b.ball && ownedBalls(t).includes(m.ball)) { t.ball = m.ball; out.profiles = true; }
    if (m.ballRandom !== b.ballRandom) { if (m.ballRandom) t.ballRandom = true; else delete t.ballRandom; out.profiles = true; }
    if (!sameSkin(m.skin, b.skin) && ownsSkin(m.skin, t.inventory)) { t.skin = structuredClone(m.skin); out.profiles = true; }
    const moved: Outfit[] = [];
    m.outfits?.forEach((outfit, i) => {
      if (!outfit || same(outfit, b.outfits?.[i])) return;
      const mineNow = ownedOutfit(outfit, t.inventory), used = t.outfits?.[i];
      if (used && same(mineNow, used)) return;
      if (used && !b.outfits?.[i]) { moved.push(mineNow); return; }
      t.outfits = withOutfit(t.outfits, i, mineNow); out.profiles = true;
    });
    for (const outfit of moved) {
      const free = Array.from({ length: OUTFIT_SLOTS }, (_, i) => i).find(i => !t.outfits?.[i]);
      if (free !== undefined) { t.outfits = withOutfit(t.outfits, free, outfit); out.profiles = true; }
    }
  }
  if (mine.activeId !== base.activeId && mine.activeId !== theirs.activeId && theirs.profiles.some(p => p.id === mine.activeId)) {
    out.activeId = mine.activeId; out.profiles = true;
  }
  return out;
}

/**
 * Device choices changed in the window, put on top of `theirs` (which may be `mine` itself when no settings loaded).
 * Returns the identities to save again; only the guest key and profiles of the merged save count.
 */
export function carryInputEdits(base: InputPreferences, mine: InputPreferences, theirs: InputPreferences, profileIds: readonly string[]): (string | null)[] {
  const edited = [null, ...profileIds].filter(id => {
    const choice = mine.choices[inputKey(id)];
    return choice !== undefined && !same(choice, base.choices[inputKey(id)]);
  });
  for (const id of edited) theirs.choices[inputKey(id)] = [...mine.choices[inputKey(id)]!];
  return edited;
}
