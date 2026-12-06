import { tList } from '../i18n';

/** Quips per trigger in the active language. A getter so a language change takes effect at once (never cache in constants). */
export const QUIPS = {
  get player(): readonly string[] { return tList('quip.player'); },
  get playerGift(): readonly string[] { return tList('quip.playerGift'); },
  get bot(): readonly string[] { return tList('quip.bot'); },
  get botGreedy(): readonly string[] { return tList('quip.botGreedy'); },
  get gift2p(): readonly string[] { return tList('quip.gift2p'); },
};

export function quip(list: readonly string[], rand: () => number): string { return list[Math.floor(rand() * list.length)]; }
