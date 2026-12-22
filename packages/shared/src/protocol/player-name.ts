/** Longest player name in UTF-16 code units: profile, handshake, signal `create`, board and the name inputs. */
export const PLAYER_NAME_MAX = 18;

/** Control characters, line/paragraph separators, bidi embeddings, overrides and isolates: they could reverse or break the text around a name. Also half of a surrogate pair, which PostgreSQL cannot store (#2781). */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069\p{Cs}]/gu;

/**
 * One character as a player sees it: a flag, or a base with its accents, skin tone and tags, joined to the next one by ZWJ. A
 * pattern and not `Intl.Segmenter`, which Firefox has only from 125: a missing one would make every stored profile unreadable.
 */
const CHARACTER = /\p{RI}{2}|\P{M}[\p{M}\p{EMod}\u{E0020}-\u{E007F}]*(?:\u200D\P{M}[\p{M}\p{EMod}\u{E0020}-\u{E007F}]*)*|\p{M}/gu;

/** A raw name with the unsafe characters stripped, then trimmed. */
const strip = (raw: string): string => raw.replace(UNSAFE, '').trim();

/** The one player-name rule for names from the wire: stripped and trimmed, 1 to `PLAYER_NAME_MAX` characters; null otherwise. The board refuses more on top (`boardName`). */
export function playerName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = strip(v);
  return name.length >= 1 && name.length <= PLAYER_NAME_MAX ? name : null;
}

/** The same rule for stored and typed names, which are cut instead of refused: stripped, trimmed and cut to `PLAYER_NAME_MAX` between whole characters; '' when nothing is left. */
export function clipPlayerName(raw: string): string {
  const name = strip(raw);
  if (name.length <= PLAYER_NAME_MAX) return name;
  let out = '';
  for (const [character] of name.matchAll(CHARACTER)) {
    if (out.length + character.length > PLAYER_NAME_MAX) break;
    out += character;
  }
  return out.trim();
}
