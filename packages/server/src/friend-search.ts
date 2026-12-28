import { FRIEND_SEARCH_MIN, playerName, type BoardVisibility, type FriendRelation } from '@wobble/shared';

/**
 * Who the player search (#3067) finds: the one rule of both stores. The memory store asks `findable` and `nameRank`, PostgreSQL
 * runs `findableSql` and `nameRankSql` beside them; `test/friend-search-contract.ts` holds both to one table.
 *
 * Only a player with a published name and a live account is ever found, and never the searcher. A friend or a player with an open
 * request either way is found by every form. Anyone else must take friend requests and have a visibility the form finds (`FINDS`).
 */
export type FriendSearch =
  | { form: 'name'; name: string; number: null }
  | { form: 'number'; name: null; number: number }
  | { form: 'name-number'; name: string; number: number };

/** The visibilities each form finds. A Private profile needs its whole name beside the number, so trying numbers shows no Private name. */
export const FINDS: Record<FriendSearch['form'], readonly BoardVisibility[]> = {
  name: ['public'],
  number: ['public', 'friends'],
  'name-number': ['public', 'friends', 'private'],
};

/** The range of `account_numbers.number` (migration 041). */
const NUMBER_MIN = 1000, NUMBER_MAX = 2_147_483_647;

/** Reads the typed text; null when nobody can match it (too short, no possible name or number). A last `#` with digits is a player number. */
export function readFriendSearch(q: string): FriendSearch | null {
  const text = q.normalize('NFC').trim(), tag = /^(.*)#(\d+)$/s.exec(text);
  if (!tag) {
    const name = playerName(text);
    return name !== null && [...name].length >= FRIEND_SEARCH_MIN ? { form: 'name', name, number: null } : null;
  }
  const number = Number(tag[2]);
  if (tag[2]!.startsWith('0') || number < NUMBER_MIN || number > NUMBER_MAX) return null;
  if (tag[1]!.trim() === '') return { form: 'number', name: null, number };
  const name = playerName(tag[1]);
  return name === null ? null : { form: 'name-number', name, number };
}

/** A name as the search compares it: composed accents, lower case, one Greek sigma (the lower case of a last one differs). */
export const foldName = (name: string): string => name.normalize('NFC').toLowerCase().replaceAll('ς', 'σ');
/** `foldName` in SQL; the ICU collation lowers every alphabet, whatever the database's own locale. `text` is trusted SQL. */
export const foldNameSql = (text: string): string => `translate(lower(normalize(${text}, NFC) COLLATE "und-x-icu"), 'ς', 'σ')`;

/** How well the folded `name` matches the folded search `wanted`: 0 from its start, 1 from the start of a later word, null not at all. Plain text, so `%` and `_` are letters. */
export const nameRank = (name: string, wanted: string): 0 | 1 | null => name.startsWith(wanted) ? 0 : name.includes(` ${wanted}`) ? 1 : null;
/** `nameRank` in SQL over two folded, trusted SQL expressions. */
export const nameRankSql = (name: string, wanted: string): string => `CASE WHEN starts_with(${name}, ${wanted}) THEN 0 WHEN strpos(${name}, ' ' || ${wanted}) > 0 THEN 1 END`;

/** Whether `form` finds a published, live player other than the searcher. `visibility` is the stored one (`storedVisibility`). */
export const findable = (form: FriendSearch['form'], relation: FriendRelation, takesRequests: boolean, visibility: BoardVisibility): boolean =>
  relation !== 'none' || (takesRequests && FINDS[form].includes(visibility));
/** `findable` in SQL for the board entry `e`, with its visibility read as `storedVisibility` reads it; `relation` is NULL for none, `finds` a text[] of `FINDS`. */
export const findableSql = (e: string, relation: string, finds: string): string =>
  `(${relation} IS NOT NULL OR (${e}.allow_requests AND CASE WHEN ${e}.hidden AND ${e}.visibility = 'public' THEN 'private' ELSE ${e}.visibility END = ANY(${finds}::text[])))`;
