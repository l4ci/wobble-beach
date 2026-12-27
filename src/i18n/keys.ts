import type { de } from './lang/de';
import type { deBoard } from './lang/de/board';
import type { deSpectators } from './lang/de/spectators';

type Texts = typeof de & typeof deBoard & typeof deSpectators;

export type MsgKey = keyof Texts;
/** Keys of the table a language starts with; the others come with their screen or setting (`addTexts`). */
export type StartKey = keyof typeof de;
/** Keys whose German text is a list (quips, name lists). */
export type ListKey = { [K in MsgKey]: Texts[K] extends readonly string[] ? K : never }[MsgKey];
/** Keys with a single text. */
export type TextKey = Exclude<MsgKey, ListKey>;
