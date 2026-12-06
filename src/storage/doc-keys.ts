import { KEYS } from './keys';
import type { DocKey } from '@wobble/shared/protocol';

/** A sync document key, parsed. Profiles have no local key of their own (they live in `bv.identities`). */
type StoredDocKey = { kind: 'stats'; id: string } | { kind: 'streak'; level: number };
export type ParsedDocKey = { kind: 'profile'; id: string } | StoredDocKey;

/** The one place that writes sync keys; the strings are wire format and stay fixed. */
export const docKey = {
  profile: (id: string): DocKey => `profile:${id}`,
  stats: (id: string): DocKey => `stats:${id}`,
  streak: (level: number): DocKey => `streak:${level}`,
};

/** Only canonical levels (`7`, not `07`/`-1`/`NaN`) round-trip to the same local key. */
function parseLevel(text: string): number | null {
  const level = Number(text);
  return Number.isInteger(level) && level >= 0 && String(level) === text ? level : null;
}

export function parseDocKey(k: string): ParsedDocKey | null {
  const match = /^(profile|stats|streak):(.+)$/.exec(k);
  if (!match) return null;
  const [, kind, id] = match;
  if (kind === undefined || id === undefined) return null;
  if (kind !== 'streak') return { kind: kind as 'profile' | 'stats', id };
  const level = parseLevel(id);
  return level === null ? null : { kind: 'streak', level };
}

/** Inverse of `parseDocKey`. */
export function formatDocKey(k: ParsedDocKey): DocKey {
  return k.kind === 'streak' ? docKey.streak(k.level) : k.kind === 'stats' ? docKey.stats(k.id) : docKey.profile(k.id);
}

/** Local key of a stats or streak document. */
export function localKeyOf(k: StoredDocKey): string {
  return k.kind === 'stats' ? KEYS.stats(k.id) : KEYS.streak(k.level);
}

/** Inverse of `localKeyOf`; null for anything that is not a synced document. */
export function parseLocalKey(key: string): StoredDocKey | null {
  const match = /^bv\.(stats|streak)\.(.+)$/.exec(key);
  if (!match) return null;
  const [, kind, id] = match;
  if (id === undefined) return null;
  if (kind === 'stats') return { kind: 'stats', id };
  const level = parseLevel(id);
  return level === null ? null : { kind: 'streak', level };
}
