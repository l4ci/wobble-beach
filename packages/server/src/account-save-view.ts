import type { AccountCollection } from '@wobble/shared';

/**
 * The one view of a stored account save (#2237): which profile ids it holds and which ids its documents name. A profile is
 * stored as `profile:<id>` (identity, inventory) and `stats:<id>` (gold, XP, counters); a `null` body is a tombstone, a
 * deleted profile. Each reader below answers a different question, so each has its own name.
 */

const PROFILE = 'profile:';
const STATS = 'stats:';
const DOC_KEY = /^(profile|stats):(.+)$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The live profile id of one document: the `<id>` of a `profile:<id>` document that is no tombstone; null for any other. */
const liveProfileId = (d: AccountCollection[number]): string | null =>
  d.key.startsWith(PROFILE) && d.body !== null ? d.key.slice(PROFILE.length) : null;

/** The profiles a save holds: every `profile:<id>` document that is no tombstone, in save order. */
export const liveProfiles = (collection: AccountCollection): string[] =>
  collection.flatMap(d => { const id = liveProfileId(d); return id === null ? [] : [id]; });

/** Whether a save holds profile `id`: one of its `liveProfiles`. `LIVE_PROFILE_DOC_SQL` is the same rule in SQL. */
export const holdsProfile = (collection: AccountCollection | undefined, id: string): boolean =>
  !!collection?.some(d => liveProfileId(d) === id);

/** The profile ids with a `stats:<id>` document (gold and XP live there), tombstones included, in save order. */
export const statsProfileIds = (collection: AccountCollection): string[] =>
  collection.flatMap(d => typeof d.key === 'string' && d.key.startsWith(STATS) ? [d.key.slice(STATS.length)] : []);

/** The profile id of a `profile:<id>` or `stats:<id>` key; null for any other key or a non-string. */
export const profileIdOf = (key: unknown): string | null => typeof key === 'string' ? DOC_KEY.exec(key)?.[2] ?? null : null;

/**
 * Every profile id a `profile:<id>` or `stats:<id>` document names, tombstones included and repeats kept, in order. Reads a
 * request body as well as a stored collection: anything that is no array yields none, anything that is no document is skipped.
 */
export const namedProfileIds = (collection: unknown): string[] =>
  Array.isArray(collection) ? collection.flatMap(d => { const id = isRecord(d) ? profileIdOf(d.key) : null; return id === null ? [] : [id]; }) : [];

/**
 * `liveProfileId` in SQL, for a `jsonb` document `d` of `account_collections.body`: true for a `profile:<id>` document that is
 * no tombstone. Its id is `substr(d->>'key', 9)`.
 */
export const LIVE_PROFILE_DOC_SQL = (d: string): string => `${d}->>'key' LIKE 'profile:%' AND jsonb_typeof(${d}->'body') <> 'null'`;
