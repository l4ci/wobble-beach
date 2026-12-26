import { KEYS } from './keys';
import { docKey, formatDocKey, localKeyOf, parseDocKey, parseLocalKey } from './doc-keys';
import { parseStreak } from './streak-codec';
import { BALL_EQUIPMENT_VERSION } from '../config/balls';
import { decodeProfiles } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import { dropLockedItems, statsViolations } from './save-sanity';
import type { SyncDoc } from '@wobble/shared/protocol';
import type { Profile, ProfileStats } from '../config/types';

/** The single list of synced profile fields. `device` belongs to the device settings; a future runtime field stays local until it is listed here. The random flags and the outfit slots appear only when set (byte-identical to before the allow-list). */
const SYNCED_PROFILE_FIELDS = ['id', 'name', 'color', 'ball', 'ballRandom', 'colorRandom', 'ballEquipmentVersion', 'country', 'skin', 'inventory', 'outfits'] as const satisfies readonly (keyof Profile)[];
const OPTIONAL_PROFILE_FIELDS: ReadonlySet<string> = new Set(['ballRandom', 'colorRandom', 'outfits']);
export type SyncedProfile = Pick<Profile, typeof SYNCED_PROFILE_FIELDS[number]>;
export const projectProfile = (p: Profile): SyncedProfile =>
  Object.fromEntries(SYNCED_PROFILE_FIELDS.filter(k => !OPTIONAL_PROFILE_FIELDS.has(k) || p[k]).map(k => [k, p[k]])) as SyncedProfile;

/** Compare versions of the same key. Callers pass validated JSON documents. */
export function wins(incoming: SyncDoc, stored: SyncDoc): boolean {
  if (incoming.updatedAt !== stored.updatedAt) return incoming.updatedAt > stored.updatedAt;
  if (incoming.body === null) return false;
  if (stored.body === null) return true;
  return JSON.stringify(incoming.body) > JSON.stringify(stored.body);
}

/** Snapshot of serialized local keys; active profile, settings and legacy sources stay local. */
export function toDocs(local: Readonly<Record<string, string>>, updatedAt: number): SyncDoc[] {
  const docs: SyncDoc[] = [];
  const add = (candidate: SyncDoc) => {
    const doc = validateDoc(candidate);
    if (doc) docs.push(doc);
  };
  const { profiles } = decodeProfiles(local[KEYS.identities] ?? null, null, () => '');
  for (const p of profiles) add({ key: docKey.profile(p.id), body: p, updatedAt });
  for (const [key, raw] of Object.entries(local)) {
    const parsed = parseLocalKey(key);
    if (!parsed) continue;
    try {
      const body: unknown = JSON.parse(raw);
      if (body !== null) add({ key: formatDocKey(parsed), body, updatedAt });
    } catch { /* Corrupt local entries are not uploaded as replacement data. */ }
  }
  return gateLevelItems(docs);
}

/** Level-gated items above the level derived from the XP of the sibling `stats:<id>` document are dropped from the profile document. The XP comes from `docs`, else from `knownXp` (profile id → XP, e.g. the stored version); a profile with neither stays untouched. */
export function gateLevelItems(docs: SyncDoc[], knownXp: ReadonlyMap<string, number> = new Map()): SyncDoc[] {
  const xp = new Map<string, number>(knownXp);
  for (const d of docs) {
    const k = parseDocKey(d.key);
    if (k?.kind === 'stats' && d.body !== null) xp.set(k.id, (d.body as ProfileStats).xp);
  }
  return docs.map(d => {
    const k = parseDocKey(d.key);
    if (k?.kind !== 'profile' || d.body === null || !xp.has(k.id)) return d;
    const body = d.body as SyncedProfile;
    const inventory = dropLockedItems(body.inventory, xp.get(k.id)!);
    if (inventory.length === body.inventory.length) return d;
    // Re-run the profile codec so a worn item that left the inventory is unequipped.
    const profile = decodeProfiles(JSON.stringify([{ ...body, inventory }]), null, () => '').profiles[0];
    return profile ? { ...d, body: projectProfile(profile) } : d;
  });
}

/**
 * `next` with the outfit slots (#2687) of `held` in every profile document that has none. A version from before the slots drops
 * them on read and writes the whole profile back, and no player action empties a slot: a missing field always means "not known", never "cleared".
 */
export function carryOutfits<T extends Pick<SyncDoc, 'key' | 'body'>>(next: readonly T[], held: readonly Pick<SyncDoc, 'key' | 'body'>[]): T[] {
  const slots = new Map(held.flatMap(d => {
    const outfits = parseDocKey(d.key)?.kind === 'profile' && isRecord(d.body) ? d.body.outfits : undefined;
    return outfits ? [[d.key, outfits] as const] : [];
  }));
  return next.map(d => isRecord(d.body) && !d.body.outfits && slots.has(d.key) ? { ...d, body: { ...d.body, outfits: slots.get(d.key) } } : d);
}

/** Apply winning documents to a copy of a local snapshot. The caller resolves LWW first. */
export function fromDocs(docs: readonly SyncDoc[], local: Readonly<Record<string, string>> = {}): Record<string, string> {
  const result = { ...local };
  let profiles: Map<string, Profile> | undefined;
  const valid = docs.map(validateDoc).filter((d): d is SyncDoc => d !== null);
  for (const doc of gateLevelItems(valid)) {
    const parsed = parseDocKey(doc.key);
    if (!parsed) continue;
    if (parsed.kind === 'profile') {
      profiles ??= new Map(decodeProfiles(local[KEYS.identities] ?? null, null, () => '').profiles.map(p => [p.id, p]));
      if (doc.body === null) profiles.delete(parsed.id);
      else profiles.set(parsed.id, doc.body as Profile);
    } else {
      const key = localKeyOf(parsed);
      if (doc.body === null) delete result[key];
      else result[key] = parsed.kind === 'stats' ? encodeStats(doc.body as ProfileStats) : JSON.stringify(doc.body);
    }
  }
  if (profiles) result[KEYS.identities] = JSON.stringify([...profiles.values()].map(projectProfile));
  return result;
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Reuse local codecs for normalization; reject invalid envelopes instead of inventing IDs. */
export function validateDoc(d: SyncDoc): SyncDoc | null {
  // updatedAt is a safe non-negative integer on both sides (the server stores it as bigint): one rule for client and server.
  if (!d || typeof d.key !== 'string' || !Number.isSafeInteger(d.updatedAt) || d.updatedAt < 0) return null;
  const parsed = parseDocKey(d.key);
  if (!parsed) return null;
  if (d.body === null) return { key: d.key, body: null, updatedAt: d.updatedAt };
  try {
    const raw = JSON.stringify(d.body);
    const body: unknown = JSON.parse(raw);
    if (!isRecord(body)) return null;
    let normalized: unknown;
    if (parsed.kind === 'profile') {
      if (body.id !== parsed.id) return null;
      const profile = decodeProfiles(JSON.stringify([body]), null, () => '').profiles[0];
      if (!profile) return null;
      normalized = projectProfile(profile);
    } else if (parsed.kind === 'stats') {
      normalized = decodeStats(raw);
    } else {
      normalized = parseStreak(body);
      if (!normalized) return null;
    }
    return { key: d.key, body: normalized, updatedAt: d.updatedAt };
  } catch { return null; }
}

/** Current wire writes cannot act as historical entitlement grants. Tombstones and non-profile docs retain their rules. */
export function validateCurrentDoc(d: SyncDoc): SyncDoc | null {
  if (parseDocKey(d?.key ?? '')?.kind === 'profile' && d.body !== null && (!isRecord(d.body) || d.body.ballEquipmentVersion !== BALL_EQUIPMENT_VERSION)) return null;
  const v = validateDoc(d);
  // Wire writes are rejected, not clamped, when stats break a plausibility bound: the honest client already clamped on load.
  if (v && v.body !== null && parseDocKey(v.key)?.kind === 'stats') {
    const raw = decodeStatsStrict(d.body);
    if (raw && statsViolations(raw).length) return null;
  }
  return v;
}

/** Stats as sent, normalised but not clamped; null when not a record. */
function decodeStatsStrict(body: unknown): ProfileStats | null {
  return isRecord(body) ? decodeStats(JSON.stringify(body), false) : null;
}
