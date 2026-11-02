import type { de } from './lang/de';

export type MsgKey = keyof typeof de;
/** Schlüssel, deren deutscher Text eine Liste ist (Quips, Namenslisten). */
export type ListKey = { [K in MsgKey]: (typeof de)[K] extends readonly string[] ? K : never }[MsgKey];
/** Schlüssel mit einem einzelnen Text. */
export type TextKey = Exclude<MsgKey, ListKey>;
