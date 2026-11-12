import type { ProfileStats } from '../config/types';
import { t, type TextKey } from '../i18n';
import { WARDROBE_PAID_TOTAL } from './items';
export type { ProfileStats };

export function fmtTime(sec: number): string { const m = Math.floor(sec / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; }

// Field names `ic`/`name` kept from legacy so call sites stay untouched.
export interface AchievementDef {
  id: string; ic: string; hidden?: boolean;
  /** Name in der aktiven Sprache (Getter, liest bei jedem Zugriff). */
  readonly name: string;
  /** Stufen als [Schwelle, Titel in der aktiven Sprache] (Getter). */
  readonly tiers: [number, string][];
  /** `wardrobe`: paid cosmetics the profile owns; the inventory is not part of the stats, so the caller passes the count. */
  val(st: ProfileStats, wardrobe?: number): number;
  fmt?: (v: number) => string;
}


/** Erfolg anlegen: Name und Stufentitel kommen als Getter aus dem Wörterbuch (`ach.<id>.name`, `ach.<id>.t<n>`). */
function def(id: string, ic: string, thresholds: readonly number[], val: (st: ProfileStats, wardrobe: number) => number, extra: { hidden?: boolean } = {}, fmt?: (v: number) => string): AchievementDef {
  return {
    id, ic, ...extra, val: (st, wardrobe = 0) => val(st, wardrobe), ...(fmt ? { fmt } : {}),
    get name() { return t(`ach.${id}.name` as TextKey); },
    get tiers() { return thresholds.map((n, i): [number, string] => [n, t(`ach.${id}.t${i}` as TextKey)]); },
  };
}

// Erfolge mit Stufen: jede Stufe hat Schwelle und Titel; der Fortschritt zur nächsten Stufe wird angezeigt
export const ACH: readonly AchievementDef[] = [
  def('games', '🏖', [10, 50, 200, 1000], (st) => st.games),
  def('wins', '🏅', [1, 20, 100, 500], (st) => st.wins),
  def('points', '🎯', [100, 1000, 5000], (st) => st.points),
  def('touches', '🖐', [100, 1000, 10000, 50000], (st) => st.touches),
  def('smashes', '💥', [25, 100, 500, 2000], (st) => st.smashes),
  def('smashgame', '🌋', [5, 10, 20], (st) => st.maxSmashGame),
  def('rally', '🏐', [10, 20, 30, 50], (st) => st.longestRally),
  def('streak', '🔥', [3, 5, 10, 20], (st) => st.bestStreak),
  def('bothard', '🤖', [1, 10, 50], (st) => st.botWins[2]),
  def('shutouts', '🧹', [1, 5, 25], (st) => st.shutouts),
  def('comebacks', '🔄', [1, 5, 20], (st) => st.comebacks),
  def('turbo', '⚡', [1, 10, 50], (st) => st.turboWins),
  def('bo3', '🥇', [1, 10, 50], (st) => st.bo3Wins),
  def('clean', '🧊', [1, 25, 100], (st) => st.cleanWins),
  def('tours', '🏆', [1, 5, 20], (st) => st.tournamentWins),
  def('reactions', '💬', [10, 100, 500, 2000], (st) => (st.secret || {}).reactions || 0),
  def('replays', '🎞', [1, 10, 50, 200], (st) => (st.secret || {}).replays || 0),
  def('onlinewins', '🌐', [1, 10, 50, 200], (st) => st.onlineWins ?? 0),
  def('goldearned', '💰', [500, 5000, 25000, 100000], (st) => st.goldEarned ?? 0),
  def('wardrobe', '👒', [5, 15, 30, WARDROBE_PAID_TOTAL], (_st, wardrobe) => wardrobe),
  def('invites', '🤝', [5], (st) => (st.linkJoins || []).length),
  def('rematch', '🔁', [1], (st) => (st.secret || {}).rematch || 0),
  def('houserules', '📜', [1], (st) => (st.secret || {}).houserules || 0),
  def('newsreader', '📰', [1], (st) => (st.secret || {}).newsread || 0),
  // Versteckte Erfolge: erscheinen erst nach dem Freischalten
  def('sun', '🕶', [10], (st) => (st.secret || {}).sun || 0, { hidden: true }),
  def('logoball', '🏐', [1], (st) => (st.secret || {}).logoball || 0, { hidden: true }),
  def('turtle', '🐢', [1], (st) => (st.secret || {}).turtle || 0, { hidden: true }),
  def('fish', '🐟', [1], (st) => (st.secret || {}).fish || 0, { hidden: true }),
  def('post', '🪵', [5], (st) => (st.secret || {}).post || 0, { hidden: true }),
  def('deadball', '🫧', [1], (st) => (st.secret || {}).deadball || 0, { hidden: true }),
  def('owl', '🦉', [1], (st) => (st.secret || {}).owl || 0, { hidden: true }),
  def('zero', '🫠', [1], (st) => (st.secret || {}).zero || 0, { hidden: true }),
  def('credits', '🎬', [1], (st) => (st.secret || {}).credits || 0, { hidden: true }),
  def('polyglot', '🗣', [1], (st) => (st.secret || {}).polyglot || 0, { hidden: true }),
  def('time', '⏱', [3600, 5 * 3600, 24 * 3600], (st) => st.seconds, {}, fmtTime),
  def('screensaver', '📺', [10 * 60, 30 * 60, 60 * 60], (st) => st.botWatchSeconds, {}, fmtTime),
];
