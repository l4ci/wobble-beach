import { COLORS } from '../data/colors';
import { newProfileStats } from '../profile/model';
import { defaultSkinRef } from './skin';
import type { Device, Profile, SkinRef } from './types';

export { newProfileStats };

function normSkin(s: unknown): SkinRef {
  // legacy: stored JSON is untyped; the cast only reads `id`/`parts`, both checked below
  const o = s as Record<string, any> | null;
  if (!o || typeof o.id !== 'string') return defaultSkinRef();
  return { id: o.id, parts: Array.isArray(o.parts) ? o.parts.filter((x: unknown): x is string => typeof x === 'string') : [] };
}

/** Returns null for entries without a name (legacy filtered those out). `newId` is injected. */
export function normProfile(p: unknown, newId: () => string): Profile | null {
  // legacy: stored profiles are untyped JSON; every field is validated below
  const o = p as Record<string, any> | null;
  if (!o || !o.name) return null;
  return {
    id: o.id || newId(),
    name: String(o.name).slice(0, 18),
    color: Object.prototype.hasOwnProperty.call(COLORS, o.color) ? o.color : 'Orange',
    device: (o.device || 'auto') as Device,
    ball: o.ball ?? 'random',
    country: o.country || 'DE',
    stats: Object.assign(newProfileStats(), o.stats || {}),
    skin: normSkin(o.skin),
    ach: {},
  };
}

export function decodeProfiles(rawProfiles: string | null, rawLegacyProfile: string | null, rawActiveId: string | null, newId: () => string): { profiles: Profile[]; activeId: string | null } {
  try {
    let arr = JSON.parse(rawProfiles || 'null');
    if (!Array.isArray(arr)) { const p = JSON.parse(rawLegacyProfile || 'null'); arr = p && p.name ? [p] : []; }   // migration from the single profile
    const profiles = arr.map((p: unknown) => normProfile(p, newId)).filter((p: Profile | null): p is Profile => p !== null);
    const active = profiles.find((p: Profile) => p.id === rawActiveId) || profiles[0] || null;
    return { profiles, activeId: active ? active.id : null };
  } catch {
    return { profiles: [], activeId: null };
  }
}

export function encodeProfiles(p: Profile[]): string { return JSON.stringify(p); }
