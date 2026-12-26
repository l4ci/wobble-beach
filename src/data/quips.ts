import { DEFAULT_MAX_TOUCHES } from '../config/constants';
import { tList } from '../i18n';

/** Quips per trigger in the active language. A getter so a language change takes effect at once (never cache in constants). */
export const QUIPS = {
  get player(): readonly string[] { return tList('quip.player'); },
  get playerGift(): readonly string[] { return tList('quip.playerGift'); },
  get bot(): readonly string[] { return tList('quip.bot'); },
  get botGreedy(): readonly string[] { return tList('quip.botGreedy'); },
  get gift2p(): readonly string[] { return tList('quip.gift2p'); },
};

/** Positions of the texts that name the standard limit of three touches ("MAX 3!", "FOUR? NOPE."), the same in every language. */
const NAMES_LIMIT = { playerGift: [], botGreedy: [2, 4], gift2p: [3] } as const satisfies Partial<Record<keyof typeof QUIPS, readonly number[]>>;
/** The texts for a point by too many touches, without those that name another limit than `maxTouches`. */
export function touchQuips(name: keyof typeof NAMES_LIMIT, maxTouches: number): readonly string[] {
  const skip: readonly number[] = maxTouches === DEFAULT_MAX_TOUCHES ? [] : NAMES_LIMIT[name];
  return QUIPS[name].filter((_, i) => !skip.includes(i));
}

export function quip(list: readonly string[], rand: () => number): string { return list[Math.floor(rand() * list.length)]; }
