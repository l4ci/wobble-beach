import { KEYS } from './keys';
import { docKey, formatDocKey, localKeyOf, parseDocKey, parseLocalKey } from './doc-keys';
import { parseStreak } from './streak-codec';
import { BALL_EQUIPMENT_VERSION } from '../config/balls';
import { decodeProfiles } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import type { SyncDoc } from '../../packages/shared/src/protocol';
import type { Profile, ProfileStats } from '../config/types';

/** Die einzige Liste synchronisierter Profilfelder. `device` gehört den Geräteeinstellungen; ein künftiges Laufzeitfeld bleibt lokal, bis es hier steht. Die Random-Flags erscheinen nur, wenn sie gesetzt sind (byte-identisch zu vor der Allow-List). */
const SYNCED_PROFILE_FIELDS = ['id', 'name', 'color', 'ball', 'ballRandom', 'colorRandom', 'ballEquipmentVersion', 'country', 'skin', 'inventory'] as const satisfies readonly (keyof Profile)[];
const OPTIONAL_PROFILE_FIELDS: ReadonlySet<string> = new Set(['ballRandom', 'colorRandom']);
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
  return docs;
}

/** Apply winning documents to a copy of a local snapshot. The caller resolves LWW first. */
export function fromDocs(docs: readonly SyncDoc[], local: Readonly<Record<string, string>> = {}): Record<string, string> {
  const result = { ...local };
  let profiles: Map<string, Profile> | undefined;
  for (const candidate of docs) {
    const doc = validateDoc(candidate);
    if (!doc) continue;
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
  return validateDoc(d);
}
