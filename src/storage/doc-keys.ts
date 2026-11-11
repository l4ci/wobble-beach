import { KEYS } from './keys';
import type { DocKey } from '../../packages/shared/src/protocol';

/** Ein Sync-Dokumentschlüssel, zerlegt. Profile haben keinen eigenen lokalen Schlüssel (sie liegen in `bv.identities`). */
type StoredDocKey = { kind: 'stats'; id: string } | { kind: 'streak'; level: number };
export type ParsedDocKey = { kind: 'profile'; id: string } | StoredDocKey;

/** Einzige Stelle, die Sync-Schlüssel schreibt; die Strings sind Wire-Format und bleiben fix. */
export const docKey = {
  profile: (id: string): DocKey => `profile:${id}`,
  stats: (id: string): DocKey => `stats:${id}`,
  streak: (level: number): DocKey => `streak:${level}`,
};

/** Nur kanonische Level (`7`, nicht `07`/`-1`/`NaN`) laufen hin und zurück auf denselben lokalen Schlüssel. */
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

/** Umkehrung von `parseDocKey`. */
export function formatDocKey(k: ParsedDocKey): DocKey {
  return k.kind === 'streak' ? docKey.streak(k.level) : k.kind === 'stats' ? docKey.stats(k.id) : docKey.profile(k.id);
}

/** Lokaler Schlüssel eines Stats- oder Streak-Dokuments. */
export function localKeyOf(k: StoredDocKey): string {
  return k.kind === 'stats' ? KEYS.stats(k.id) : KEYS.streak(k.level);
}

/** Umkehrung von `localKeyOf`; null für alles, was kein synchronisiertes Dokument ist. */
export function parseLocalKey(key: string): StoredDocKey | null {
  const match = /^bv\.(stats|streak)\.(.+)$/.exec(key);
  if (!match) return null;
  const [, kind, id] = match;
  if (id === undefined) return null;
  if (kind === 'stats') return { kind: 'stats', id };
  const level = parseLevel(id);
  return level === null ? null : { kind: 'streak', level };
}
