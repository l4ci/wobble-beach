/** Letters that no Unicode decomposition reduces, and the Turkish dotless i: a player types the plain letter. */
const PLAIN: Readonly<Record<string, string>> = { 'ı': 'i', 'ł': 'l', 'ø': 'o', 'đ': 'd', 'æ': 'ae', 'œ': 'oe', '\u00df': 'ss' };

/**
 * A name as the search compares it: no case, no accents, single spaces. It does not follow a locale, so `I`, `İ`, `i` and `ı` are one
 * letter: a Turkish name is found with any keyboard. `İ` lowers to `i` plus a combining dot, which goes with the other marks.
 */
export const foldName = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[ıłøđæœ\u00df]/g, letter => PLAIN[letter]!).replace(/\s+/g, ' ').trim();

/** Whether a name holds the search text anywhere. An empty search text matches nothing: there is no search yet. */
export function nameMatches(name: string, query: string): boolean {
  const wanted = foldName(query);
  return wanted !== '' && foldName(name).includes(wanted);
}
