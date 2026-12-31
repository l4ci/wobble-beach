/**
 * The control characters no free text of a player may hold (feedback, playtest comments): C0 without the line feed, and DEL.
 * The server refuses a message with one; the game takes them out before it sends.
 */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f]/g;
export const hasControlChar = (text: string): boolean => text.search(CONTROLS) !== -1;
/** Each control character alone becomes `by` (`''` takes it out). */
export const replaceControlChars = (text: string, by: string): string => text.replace(CONTROLS, by);
/**
 * One character as a player sees it: a flag, or a base with its accents, skin tone and tags, joined to the next one by ZWJ. A
 * pattern and not `Intl.Segmenter`, which Firefox has only from 125: a missing one would make every stored profile unreadable.
 */
const CHARACTER = /\p{RI}{2}|\P{M}[\p{M}\p{EMod}\u{E0020}-\u{E007F}]*(?:\u200D\P{M}[\p{M}\p{EMod}\u{E0020}-\u{E007F}]*)*|\p{M}/gu;
/**
 * `text` without halves of surrogate pairs, in at most `max` UTF-16 units as the server counts, cut between whole characters
 * (#3206). '' when the first one alone is longer.
 */
export function cutText(text: string, max: number): string {
  const whole = text.replace(/\p{Cs}/gu, '');
  if (whole.length <= max) return whole;
  let out = '';
  for (const [character] of whole.matchAll(CHARACTER)) {
    if (out.length + character.length > max) break;
    out += character;
  }
  return out;
}
