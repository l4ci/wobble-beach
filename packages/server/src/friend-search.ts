import { FRIEND_SEARCH_MIN, playerName, type BoardVisibility, type FriendRelation } from '@wobble/shared';

/**
 * Who the player search (#3067) finds: the one rule of both stores. The memory store asks `findable` and `nameRank`, PostgreSQL
 * runs `findableSql` and `nameRankSql` beside them; `test/friend-search-contract.ts` holds both to one table.
 *
 * Only a player with a published name and a live account is ever found, and never the searcher. A friend or a player with an open
 * request either way is found by every form. Anyone else must take friend requests and have a visibility the form finds (`FINDS`).
 */
export type FriendSearchForm = 'name' | 'number' | 'name-number';
/**
 * What a typed text asks for, one part or both. `name` is the whole text as a name; `tag` reads a last `#` with digits as a player
 * number, with the whole name before it. `Player#2024` has both, because a name may end like that.
 */
export interface FriendSearch { name: string | null; tag: { form: 'number'; name: null; number: number } | { form: 'name-number'; name: string; number: number } | null }

/** The visibilities each form finds. A Private profile needs its whole name beside the number. */
export const FINDS: Record<FriendSearchForm, readonly BoardVisibility[]> = {
  name: ['public'],
  number: ['public', 'friends'],
  'name-number': ['public', 'friends', 'private'],
};

/** The range of `account_numbers.number` (migration 041). */
const NUMBER_MIN = 1000, NUMBER_MAX = 2_147_483_647;

/** The player number the digits write, null when no player can have it. */
function playerNumber(digits: string): number | null {
  const number = Number(digits);
  return /^[1-9]\d*$/.test(digits) && number >= NUMBER_MIN && number <= NUMBER_MAX ? number : null;
}

function readTag(text: string): FriendSearch['tag'] {
  const parts = /^(.*)#(\d+)$/s.exec(text), number = parts && playerNumber(parts[2]!);
  if (!parts || number === null) return null;
  if (parts[1]!.trim() === '') return { form: 'number', name: null, number };
  const name = playerName(parts[1]);
  return name === null ? null : { form: 'name-number', name, number };
}

/** Reads the typed text; null when nobody can match it (too short, no possible name or number). */
export function readFriendSearch(q: string): FriendSearch | null {
  const text = q.normalize('NFC').trim(), whole = playerName(text), tag = readTag(text);
  const name = whole !== null && [...whole].length >= FRIEND_SEARCH_MIN ? whole : null;
  return name === null && tag === null ? null : { name, tag };
}

/** Whether the typed text holds a player number, with or without its `#`: such a search has a budget of its own (`friendNumberBudget`). */
export const holdsPlayerNumber = (q: string): boolean => {
  const digits = /(?:^|#)(\d+)$/.exec(q.normalize('NFC').trim());
  return digits !== null && playerNumber(digits[1]!) !== null;
};

/** A name as the search compares it: composed accents, lower case, one Greek sigma (the lower case of a last one differs). */
export const foldName = (name: string): string => name.normalize('NFC').toLowerCase().replaceAll('ς', 'σ');
/** `foldName` in SQL; the ICU collation lowers every alphabet, whatever the database's own locale. `text` is trusted SQL. */
export const foldNameSql = (text: string): string => `translate(lower(normalize(${text}, NFC) COLLATE "und-x-icu"), 'ς', 'σ')`;

/** How well the folded `name` matches the folded search `wanted`: 0 from its start, 1 from the start of a later word, null not at all. Plain text, so `%` and `_` are letters. */
export const nameRank = (name: string, wanted: string): 0 | 1 | null => name.startsWith(wanted) ? 0 : name.includes(` ${wanted}`) ? 1 : null;
/** `nameRank` in SQL over two folded, trusted SQL expressions. */
export const nameRankSql = (name: string, wanted: string): string => `CASE WHEN starts_with(${name}, ${wanted}) THEN 0 WHEN strpos(${name}, ' ' || ${wanted}) > 0 THEN 1 END`;

/** Whether `form` finds a published, live player other than the searcher. `visibility` is the stored one (`storedVisibility`). */
export const findable = (form: FriendSearchForm, relation: FriendRelation, takesRequests: boolean, visibility: BoardVisibility): boolean =>
  relation !== 'none' || (takesRequests && FINDS[form].includes(visibility));
/** `findable` in SQL for the board entry `e`, with its visibility read as `storedVisibility` reads it; `relation` is NULL for none, `finds` a text[] of `FINDS`. */
export const findableSql = (e: string, relation: string, finds: string): string =>
  `(${relation} IS NOT NULL OR (${e}.allow_requests AND CASE WHEN ${e}.hidden AND ${e}.visibility = 'public' THEN 'private' ELSE ${e}.visibility END = ANY(${finds}::text[])))`;
