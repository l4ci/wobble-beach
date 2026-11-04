import { BALL_STYLE_COUNT } from '../config/constants';
import { COLORS } from '../data/colors';
import { countryCode } from '../data/countries';
import { normInventory, normSkinRef, ownedFromSkin } from '../data/items';
import { newProfileStats } from '../profile/model';
import { defaultSkinRef } from '../config/skin';
import { normStats } from './stats-codec';
import type { Device, Profile, ProfileStats, SkinRef } from '../config/types';

export { newProfileStats };

function normSkin(s: unknown): SkinRef {
  // legacy: stored JSON is untyped; the cast only reads `id`/`parts`, both checked below
  const o = s as Record<string, any> | null;
  if (!o || typeof o.id !== 'string') return defaultSkinRef();
  const parts: string[] = Array.isArray(o.parts) ? o.parts.filter((x: unknown): x is string => typeof x === 'string') : [];
  // Gültigkeit (unbekannte Kopfform, unbekannte Items) entscheidet allein `normSkinRef` aus dem Katalog
  return normSkinRef({ id: o.id, parts });
}

/** Returns null for entries without a name (legacy filtered those out). `newId` is injected. Builds identity fields one by one: leftover `stats`, `ach` and unknown fields are ignored. */
export function normProfile(p: unknown, newId: () => string): Profile | null {
  // legacy: stored profiles are untyped JSON; every field is validated below
  const o = p as Record<string, any> | null;
  if (!o || !o.name) return null;
  const skin = normSkin(o.skin);
  // Fehlt `inventory` (altes Profil), gilt das ausgerüstete Set als besessen; freie Items sind immer dabei
  const owned: string[] = Array.isArray(o.inventory) ? o.inventory.filter((x: unknown): x is string => typeof x === 'string') : ownedFromSkin(skin);
  return {
    id: o.id || newId(),
    name: String(o.name).slice(0, 18),
    color: Object.prototype.hasOwnProperty.call(COLORS, o.color) ? o.color : 'Orange',
    device: (o.device || 'auto') as Device,
    // Historical absence and malformed choices keep the legacy random fallback.
    ball: typeof o.ball === 'number' && Number.isInteger(o.ball) && o.ball >= 0 && o.ball < BALL_STYLE_COUNT ? o.ball : 'random',
    country: countryCode(o.country),
    skin,
    inventory: normInventory(owned),
  };
}

function pickActive(profiles: Profile[], rawActiveId: string | null): { profiles: Profile[]; activeId: string | null } {
  const active = profiles.find(p => p.id === rawActiveId) || profiles[0] || null;
  return { profiles, activeId: active ? active.id : null };
}

/** Decodes the identity list (`bv.identities`). */
export function decodeProfiles(rawIdentities: string | null, rawActiveId: string | null, newId: () => string): { profiles: Profile[]; activeId: string | null } {
  try {
    const arr = JSON.parse(rawIdentities || 'null');
    if (!Array.isArray(arr)) return { profiles: [], activeId: null };
    return pickActive(arr.map((p: unknown) => normProfile(p, newId)).filter((p: Profile | null): p is Profile => p !== null), rawActiveId);
  } catch {
    return { profiles: [], activeId: null };
  }
}

/** Splits the old nested format (`bv.profiles`, else the single `bv.profile`) into identities and per-id stats. Pure; the repository writes the result. */
export function splitNestedProfiles(rawNested: string | null, rawLegacyProfile: string | null, newId: () => string): { profiles: Profile[]; stats: Record<string, ProfileStats> } {
  try {
    let arr = JSON.parse(rawNested || 'null');
    if (!Array.isArray(arr)) { const p = JSON.parse(rawLegacyProfile || 'null'); arr = p && p.name ? [p] : []; }   // single-profile fallback
    const profiles: Profile[] = [], stats: Record<string, ProfileStats> = {};
    for (const raw of arr) {
      const p = normProfile(raw, newId);
      if (!p) continue;
      profiles.push(p);
      stats[p.id] = normStats(raw.stats);
    }
    return { profiles, stats };
  } catch {
    return { profiles: [], stats: {} };
  }
}

export function encodeProfiles(p: Profile[]): string { return JSON.stringify(p); }
