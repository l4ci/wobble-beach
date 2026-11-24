import type { ACHIEVEMENT_ICON_IDS } from '../config/icon-ids';
import type { ProfileStats } from '../config/types';
import { t, type TextKey } from '../i18n';
import { ACH_TIERS, type AchievementTiers } from './achievement-tiers';
import { COSMETIC_SETS } from './cosmetic-sets';
export type { ProfileStats };
export { ownedCounts, setTiers, type OwnedCounts } from './achievement-tiers';

export function fmtTime(sec: number): string { const m = Math.floor(sec / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; }

/** Drawing metadata stays browser-free; UI consumers resolve the shared registry. */
export type AchievementIconId = typeof ACHIEVEMENT_ICON_IDS[number];

/** An achievement of the tier table (`data/achievement-tiers`, shared with the server) with its text and icon. */
export interface AchievementDef extends AchievementTiers {
  ic: AchievementIconId;
  /** Name in der aktiven Sprache (Getter, liest bei jedem Zugriff). */
  readonly name: string;
  /** Stufen als [Schwelle, Titel in der aktiven Sprache] (Getter). */
  readonly tiers: [number, string][];
  fmt?: (v: number) => string;
}

/** By id: the tier table entry each `def` takes its thresholds, value and flags from. */
const TIERS = new Map(ACH_TIERS.map(a => [a.id, a]));

/**
 * Erfolg anlegen: Name und Stufentitel kommen als Getter aus dem Wörterbuch (`ach.<id>.name`, `ach.<id>.t<n>`); Schwellen,
 * Wert und Flags aus der Stufentabelle (`ACH_TIERS`). `titleOf` picks the title key per step when steps can drop out (sets);
 * by default step i reads `t<i>`.
 */
function def(id: string, ic: AchievementIconId, extra: { titleOf?: (n: number, i: number) => number; fmt?: (v: number) => string } = {}): AchievementDef {
  const a = TIERS.get(id);
  if (!a) throw new Error(`achievement ${id} is not in ACH_TIERS`);
  const { titleOf = (_n: number, i: number) => i, fmt } = extra, { thresholds } = a;
  return {
    ...a, ic, ...(fmt ? { fmt } : {}),
    get name() { return t(`ach.${id}.name` as TextKey); },
    get tiers() { return thresholds.map((n, i): [number, string] => [n, t(`ach.${id}.t${titleOf(n, i)}` as TextKey)]); },
  };
}

// Erfolge mit Stufen: jede Stufe hat Schwelle und Titel; der Fortschritt zur nächsten Stufe wird angezeigt. Same ids and order
// as ACH_TIERS (tests/unit/data/achievements.test.ts).
export const ACH: readonly AchievementDef[] = [
  def('games', 'achievement:ball'),
  def('wins', 'achievement:medal'),
  def('points', 'achievement:target'),
  def('touches', 'achievement:hand'),
  def('smashes', 'achievement:burst'),
  def('smashgame', 'achievement:burst'),
  def('rally', 'achievement:ball'),
  def('streak', 'achievement:flame'),
  def('bothard', 'achievement:robot'),
  def('shutouts', 'achievement:shield'),
  def('comebacks', 'achievement:cycle'),
  def('turbo', 'achievement:bolt'),
  def('bo3', 'achievement:medal'),
  def('clean', 'achievement:shield'),
  def('tours', 'achievement:trophy'),
  def('reactions', 'achievement:bubble'),
  def('replays', 'achievement:film'),
  def('onlinewins', 'achievement:globe'),
  def('goldearned', 'achievement:coin'),
  def('wardrobe', 'achievement:hat'),
  // Titles: t0 the first set, t1 five sets, t2 all sets (the last step, whatever its count).
  def('sets', 'achievement:hat', { titleOf: n => n === COSMETIC_SETS.length ? 2 : n === 1 ? 0 : 1 }),
  def('invites', 'achievement:people'),
  def('rematch', 'achievement:cycle'),
  def('houserules', 'achievement:scroll'),
  def('newsreader', 'achievement:scroll'),
  // Versteckte Erfolge: erscheinen erst nach dem Freischalten
  def('sun', 'achievement:sun'),
  def('logoball', 'achievement:ball'),
  def('turtle', 'achievement:turtle'),
  def('fish', 'achievement:fish'),
  def('post', 'achievement:post'),
  def('deadball', 'achievement:deadball'),
  def('owl', 'achievement:moon'),
  def('zero', 'achievement:zero'),
  def('credits', 'achievement:credits'),
  def('polyglot', 'achievement:polyglot'),
  def('time', 'achievement:clock', { fmt: fmtTime }),
  def('screensaver', 'achievement:tv', { fmt: fmtTime }),
];
