import { tList } from '../i18n';

/** Sprüche je Auslöser in der aktiven Sprache. Getter, damit ein Sprachwechsel sofort greift (nie in Konstanten zwischenspeichern). */
export const QUIPS = {
  get player(): readonly string[] { return tList('quip.player'); },
  get playerGift(): readonly string[] { return tList('quip.playerGift'); },
  get bot(): readonly string[] { return tList('quip.bot'); },
  get botGreedy(): readonly string[] { return tList('quip.botGreedy'); },
  get gift2p(): readonly string[] { return tList('quip.gift2p'); },
};

export function quip(list: readonly string[], rand: () => number): string { return list[Math.floor(rand() * list.length)]; }
