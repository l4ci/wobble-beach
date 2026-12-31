/**
 * The control characters no free text of a player may hold (feedback, playtest comments): C0 without the line feed, and DEL.
 * The server refuses a message with one; the game takes them out before it sends.
 */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f]/g;
export const hasControlChar = (text: string): boolean => text.search(CONTROLS) !== -1;
/** Each control character alone becomes `by` (`''` takes it out). */
export const replaceControlChars = (text: string, by: string): string => text.replace(CONTROLS, by);
