import { bool, exact, int, list, lit, nullable, obj, opt, str, type Check } from './check';
import { PLAYER_NAME_MAX } from './player-name';
import { MATCH_DECLARED_MAX_PARTS, isItemId } from './match';

/** Country codes of the public board, equal to the client's `COUNTRY_CODES` (same order; `XX` = no flag). A unit test guards the parity. */
export const BOARD_COUNTRIES: readonly string[] = ['DE', 'AT', 'CH', 'NL', 'BE', 'FR', 'IT', 'ES', 'PT', 'GB', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'HU', 'GR', 'TR', 'UA', 'US', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AU', 'NZ', 'ZA', 'XX'];
/** Continents of the regional boards (#1699). */
export type BoardContinent = 'EU' | 'NA' | 'SA' | 'AS' | 'OC' | 'AF';
export const BOARD_CONTINENTS: readonly BoardContinent[] = ['EU', 'NA', 'SA', 'AS', 'OC', 'AF'];
/** The continent board of each board country (#1699); `XX` (no flag) has none. A unit test holds the keys equal to `BOARD_COUNTRIES`. */
export const BOARD_CONTINENT: Readonly<Record<string, BoardContinent | null>> = {
  DE: 'EU', AT: 'EU', CH: 'EU', NL: 'EU', BE: 'EU', FR: 'EU', IT: 'EU', ES: 'EU', PT: 'EU', GB: 'EU', IE: 'EU', DK: 'EU', SE: 'EU', NO: 'EU',
  FI: 'EU', PL: 'EU', CZ: 'EU', HU: 'EU', GR: 'EU', TR: 'EU', UA: 'EU',
  US: 'NA', CA: 'NA', MX: 'NA', BR: 'SA', AR: 'SA', JP: 'AS', KR: 'AS', CN: 'AS', IN: 'AS', AU: 'OC', NZ: 'OC', ZA: 'AF',
  XX: null,
};
/** Longest board name in UTF-16 code units, after trim and NFC. */
export const BOARD_NAME_MAX = PLAYER_NAME_MAX;

/** Control, line/paragraph separator and format characters are refused (bidi overrides and isolates, LRM/RLM, zero-width space and non-joiner, BOM), except ZWJ and the emoji tag characters, which emoji sequences need. */
const REFUSED = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u;
const ALLOWED_FORMAT = /[\u200D\u{E0020}-\u{E007F}]/gu;

/** The stored form of a board name (trim, then NFC), or null when it is not a valid name. */
export function boardName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim().normalize('NFC');
  if (name.length === 0 || name.length > BOARD_NAME_MAX) return null;
  return REFUSED.test(name.replace(ALLOWED_FORMAT, '')) ? null : name;
}
export const isBoardProfileId: Check<string> = (v): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
export const isBoardCountry: Check<string> = (v): v is string => typeof v === 'string' && BOARD_COUNTRIES.includes(v);

/**
 * What the board profile wears (#2325 T2), as the public profile shows it: head shape (`SkinRef.id`), part item ids
 * (`SkinRef.parts`), colour name and ball id. Only the shape of the ids is checked here; the server keeps what the profile owns.
 */
export interface ProfileLook { skin: string; parts: string[]; color: string; ball: string }
export const isProfileLook: Check<ProfileLook> = obj<ProfileLook>({ skin: isItemId, parts: list(isItemId, MATCH_DECLARED_MAX_PARTS), color: isItemId, ball: isItemId });

/**
 * Body of `PUT /account/board-entry`: what the client publishes. `hidden` is not part of it; like any unlisted key it is refused (#2475).
 * `look` (#2325 T2) is optional, so a client from before it still publishes; a write without it stores no look.
 */
export interface BoardEntryWrite { profileId: string; name: string; country: string; chosen: boolean; look?: ProfileLook }
export const isBoardEntryWrite: Check<BoardEntryWrite> = (v): v is BoardEntryWrite =>
  exact<BoardEntryWrite>({ profileId: isBoardProfileId, name: (x): x is string => boardName(x) !== null, country: isBoardCountry, chosen: bool, look: opt(isProfileLook) })(v);

/** From the account's first ranked duel on, its board country changes at most once in this many days (#1699, ruling 6); before it, freely. */
export const BOARD_COUNTRY_CHANGE_DAYS = 30;
export const BOARD_COUNTRY_CHANGE_MS = BOARD_COUNTRY_CHANGE_DAYS * 86_400_000;

/**
 * Who sees the account's profile (#2325 T3): `public` shows it to anyone and lists the account on the leaderboard; `private`
 * answers visitors like an unknown id and keeps the account off the leaderboard (its rating stays). `friends` (#2326) shows the
 * profile to the account's friends only and keeps it off the leaderboard like `private`; `hidden` is true for both.
 */
export const BOARD_VISIBILITIES = ['public', 'friends', 'private'] as const;
export type BoardVisibility = typeof BOARD_VISIBILITIES[number];
export const isBoardVisibility: Check<BoardVisibility> = (v): v is BoardVisibility => (BOARD_VISIBILITIES as readonly unknown[]).includes(v);
/**
 * The account's own entry as the server holds it. profileId, name and country are all null until a first publish (a row may exist with only `hidden`). Never carries an e-mail or account id.
 * `countryChangeAt`: while a country change is locked, the time (epoch ms) from which the next one is accepted; null while a change is possible now (#1699).
 * `look` (#2325 T2): the look as stored, without the items the profile does not own; null without one. Optional on the wire, so
 * a reply from a server before it still reads.
 * `visibility` (#2325 T3) is the owner's choice; `hidden` mirrors it (`private`) for clients from before T3 and goes in a later release.
 * Optional on the wire, so a reply from a server before T3 still reads: `visibilityOf` falls back to `hidden`.
 */
export interface BoardEntry { profileId: string | null; name: string | null; country: string | null; chosen: boolean; hidden: boolean; visibility?: BoardVisibility; countryChangeAt: number | null; look?: ProfileLook | null;
  /** The entry's own public profile id (#2365), sent to its owner only; absent without an entry. Its form is `isPublicId` (in `./profile`, which imports this file). */
  publicId?: string }
export const isBoardEntry: Check<BoardEntry> = obj<BoardEntry>({ profileId: nullable(isBoardProfileId), name: nullable(str(1, BOARD_NAME_MAX)), country: nullable(isBoardCountry), chosen: bool, hidden: bool, visibility: opt(isBoardVisibility), countryChangeAt: nullable(int(0)), look: opt(nullable(isProfileLook)), publicId: opt(str(22, 22)) });
/** The entry's visibility; a reply from a server before #2325 T3 has only `hidden`. */
export const visibilityOf = (e: Pick<BoardEntry, 'hidden' | 'visibility'>): BoardVisibility => e.visibility ?? (e.hidden ? 'private' : 'public');
/** The 409 body of `PUT /account/board-entry` for a country change inside the lock: nothing of the write is kept (#1699). */
export interface BoardCountryLocked { error: 'country-locked'; countryChangeAt: number }
export const isBoardCountryLocked: Check<BoardCountryLocked> = obj<BoardCountryLocked>({ error: lit('country-locked'), countryChangeAt: int(0) });

/** Body of `PUT /account/board-entry/visibility`. */
export interface BoardVisibilityWrite { visibility: BoardVisibility }
export const isBoardVisibilityWrite: Check<BoardVisibilityWrite> = exact<BoardVisibilityWrite>({ visibility: isBoardVisibility });
/** Body of `PUT /account/board-entry/hidden`, the visibility of clients from before #2325 T3 (`true` is private); goes in a later release. */
export interface BoardHiddenWrite { hidden: boolean }
export const isBoardHiddenWrite: Check<BoardHiddenWrite> = exact<BoardHiddenWrite>({ hidden: bool });
