import { KEYS } from './keys';
import { BALL_EQUIPMENT_VERSION } from '../config/balls';
import { decodeProfiles } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import type { SyncDoc } from './sync-protocol';
import type { Profile, ProfileStats } from '../config/types';

/** Input preferences belong to this device's settings, never to a synced identity. */
export function projectProfile(profile: Profile): Omit<Profile, 'device'> {
  return {
    id: profile.id, name: profile.name, color: profile.color, ball: profile.ball,
    ...(profile.ballRandom ? { ballRandom: true as const } : {}), ...(profile.colorRandom ? { colorRandom: true as const } : {}),
    ballEquipmentVersion: profile.ballEquipmentVersion,
    country: profile.country, skin: profile.skin, inventory: profile.inventory,
  };
}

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
  for (const p of profiles) add({ key: `profile:${p.id}`, body: p, updatedAt });
  for (const [key, raw] of Object.entries(local)) {
    const match = /^bv\.(stats|streak)\.(.+)$/.exec(key);
    if (!match) continue;
    try {
      const docKey = match[1] === 'stats' ? `stats:${match[2]}` as const : `streak:${Number(match[2])}` as const;
      // Only canonical streak keys round-trip to the same local key.
      if (match[1] === 'streak' && key !== KEYS.streak(Number(match[2]))) continue;
      const body: unknown = JSON.parse(raw);
      if (body !== null) add({ key: docKey, body, updatedAt });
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
    if (doc.key.startsWith('profile:')) {
      profiles ??= new Map(decodeProfiles(local[KEYS.identities] ?? null, null, () => '').profiles.map(p => [p.id, p]));
      const id = doc.key.slice('profile:'.length);
      if (doc.body === null) profiles.delete(id);
      else profiles.set(id, doc.body as Profile);
    } else {
      const key = doc.key.startsWith('stats:') ? KEYS.stats(doc.key.slice('stats:'.length)) : KEYS.streak(Number(doc.key.slice('streak:'.length)));
      if (doc.body === null) delete result[key];
      else result[key] = doc.key.startsWith('stats:') ? encodeStats(doc.body as ProfileStats) : JSON.stringify(doc.body);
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
  const match = /^(profile|stats|streak):(.+)$/.exec(d.key);
  if (!match) return null;
  const [, kind, id] = match;
  if (kind === 'streak' && (!Number.isInteger(Number(id)) || Number(id) < 0 || String(Number(id)) !== id)) return null;
  if (d.body === null) return { key: d.key, body: null, updatedAt: d.updatedAt };
  try {
    const raw = JSON.stringify(d.body);
    const body: unknown = JSON.parse(raw);
    if (!isRecord(body)) return null;
    let normalized: unknown;
    if (kind === 'profile') {
      if (body.id !== id) return null;
      const profile = decodeProfiles(JSON.stringify([body]), null, () => '').profiles[0];
      if (!profile) return null;
      normalized = projectProfile(profile);
    } else if (kind === 'stats') {
      normalized = decodeStats(raw);
    } else {
      if (!Number.isInteger(body.cur) || (body.cur as number) < 0 || !Number.isInteger(body.best) || (body.best as number) < 0) return null;
      normalized = { cur: body.cur, best: body.best };
    }
    return { key: d.key, body: normalized, updatedAt: d.updatedAt };
  } catch { return null; }
}

/** Current wire writes cannot act as historical entitlement grants. Tombstones and non-profile docs retain their rules. */
export function validateCurrentDoc(d: SyncDoc): SyncDoc | null {
  if (d?.key?.startsWith('profile:') && d.body !== null && (!isRecord(d.body) || d.body.ballEquipmentVersion !== BALL_EQUIPMENT_VERSION)) return null;
  return validateDoc(d);
}
