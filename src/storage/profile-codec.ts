import { clipPlayerName } from '@wobble/shared/protocol';
import { countryCode } from '../data/countries';
import { newProfileStats } from '../profile/model';
import { readOutfits } from '../profile/outfits';
import { normStats } from './stats-codec';
import { isFutureProfileVersion, upgradeProfileEquipment } from './profile-upgrades';
import type { Device, Profile, ProfileStats } from '../config/types';

export { newProfileStats };

/** Input preferences belong to this device's settings, never to a stored or synced identity. */
/** A stored name that cleans to nothing (only control or bidi characters) keeps its entry under this name instead of losing it. */
export const FALLBACK_PLAYER_NAME = 'Player';

export function omitDevice<T extends object>(identity: T): Omit<T, 'device'> {
  const { device: _device, ...rest } = identity as T & { device?: unknown };
  return rest;
}

/** Returns null for entries without a name (legacy filtered those out). `newId` is injected. Builds identity fields one by one: leftover `stats`, `ach` and unknown fields are ignored. */
export function normProfile(p: unknown, newId: () => string): Profile | null {
  // legacy: stored profiles are untyped JSON; every field is validated below
  const o = p as Record<string, any> | null;
  if (!o || !o.name) return null;
  const equipment = upgradeProfileEquipment(o);
  if (!equipment) return null;
  const outfits = readOutfits(o.outfits, equipment.inventory);
  return {
    id: o.id || newId(),
    name: clipPlayerName(String(o.name)) || FALLBACK_PLAYER_NAME,
    color: equipment.color,
    device: (o.device || 'auto') as Device,
    ball: equipment.ball,
    // Random flags (#577) stay absent until first used, so existing saves encode to the same bytes.
    ...(o.ballRandom === true ? { ballRandom: true as const } : {}),
    ...(o.colorRandom === true ? { colorRandom: true as const } : {}),
    ballEquipmentVersion: equipment.ballEquipmentVersion,
    country: countryCode(o.country),
    skin: equipment.skin,
    inventory: equipment.inventory,
    // Absent until the first own set is saved (#2687), as the random flags.
    ...(outfits ? { outfits } : {}),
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

/** Protect unknown persisted equipment formats from whole-list replacement by this build. */
export function unsupportedProfileSchema(raw: string | null): boolean {
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.some(p => p !== null && typeof p === 'object' && 'ballEquipmentVersion' in p
      && isFutureProfileVersion(p.ballEquipmentVersion));
  } catch { return false; }
}
