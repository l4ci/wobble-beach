import { bool, nullable, obj, str, type Check } from './check';

/** Country codes of the public board, equal to the codes of the client's `COUNTRY_FLAGS` (same order; `XX` = no flag). A unit test guards the parity. */
export const BOARD_COUNTRIES: readonly string[] = ['DE', 'AT', 'CH', 'NL', 'BE', 'FR', 'IT', 'ES', 'PT', 'GB', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'HU', 'GR', 'TR', 'UA', 'US', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AU', 'NZ', 'ZA', 'XX'];
/** Longest board name in UTF-16 code units, after trim and NFC. */
export const BOARD_NAME_MAX = 18;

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

/** Body of `PUT /account/board-entry`: what the client publishes. `hidden` is not part of it; the server ignores such a key. */
export interface BoardEntryWrite { profileId: string; name: string; country: string; chosen: boolean }
export const isBoardEntryWrite: Check<BoardEntryWrite> = (v): v is BoardEntryWrite =>
  obj<BoardEntryWrite>({ profileId: isBoardProfileId, name: (x): x is string => boardName(x) !== null, country: isBoardCountry, chosen: bool })(v);

/** The account's own entry as the server holds it. profileId, name and country are all null until a first publish (a row may exist with only `hidden`). Never carries an e-mail or account id. */
export interface BoardEntry { profileId: string | null; name: string | null; country: string | null; chosen: boolean; hidden: boolean }
export const isBoardEntry: Check<BoardEntry> = obj<BoardEntry>({ profileId: nullable(isBoardProfileId), name: nullable(str(1, BOARD_NAME_MAX)), country: nullable(isBoardCountry), chosen: bool, hidden: bool });

/** Body of `PUT /account/board-entry/hidden`. */
export interface BoardHiddenWrite { hidden: boolean }
export const isBoardHiddenWrite: Check<BoardHiddenWrite> = obj<BoardHiddenWrite>({ hidden: bool });
