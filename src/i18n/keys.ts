import type { de } from './lang/de';

export type MsgKey = keyof typeof de;
/** Keys whose German text is a list (quips, name lists). */
export type ListKey = { [K in MsgKey]: (typeof de)[K] extends readonly string[] ? K : never }[MsgKey];
/** Keys with a single text. */
export type TextKey = Exclude<MsgKey, ListKey>;
