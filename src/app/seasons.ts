import { activeSeasons, seasonLastDay, type SeasonId } from '../data/seasons';
import { matchSeasonIds } from '../config/sky';
import { weekSets } from '../data/theme-weeks';

interface Deps {
  /** The current date; the calendar season is derived from it. */
  now(): Date;
  /** The seasons the running match brings along: those of the host online, those of its start when it goes on after a reload; else undefined. */
  matchSeasons(): readonly SeasonId[] | undefined;
}

/** The seasons of matches and scenery (`matchSeasonIds`): never spring, summer or autumn. Sales ask `itemSeasons`. */
export interface Seasons {
  /** Those of the match first, then the debug pin, then the calendar. */
  current(): readonly SeasonId[];
  /** This device's seasons right now (debug pin, else the clock), whatever match runs: what an online host sends. Changes nothing. */
  local(): readonly SeasonId[];
  /** Recompute the calendar seasons from the clock (at a match start and once per set). */
  refresh(): void;
  /** Debug hook: pin one season, or `null` to pin none (empty list). */
  pin(id: SeasonId | null): void;
}

export function createSeasons(deps: Deps): Seasons {
  const today = (): readonly SeasonId[] => matchSeasonIds(itemSeasons(deps.now()));
  let calendar = today();
  let pinned: readonly SeasonId[] | undefined;
  return {
    current: () => deps.matchSeasons() ?? pinned ?? calendar,
    local: () => pinned ?? today(),
    refresh: () => { calendar = today(); },
    pin: id => { pinned = id === null ? [] : matchSeasonIds([id]); },
  };
}

/**
 * The costumes of the bots for the coming match (#2950). `begin` reads the clock for scenery and bots, before the outfits are read
 * ahead; `sets` then stays the same until the next `begin`, so the match draws the outfits that were loaded.
 */
export function createMatchDay(seasons: Pick<Seasons, 'refresh' | 'local'>): { begin(): void; sets(): readonly string[] } {
  let sets = weekSets(seasons.local());
  return { begin: () => { seasons.refresh(); sets = weekSets(seasons.local()); }, sets: () => sets };
}

/** Fresh local calendar for acquisitions; online scenery and debug pins never extend a sale. */
export function itemSeasons(date = new Date()): readonly SeasonId[] {
  return activeSeasons(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Milliseconds until the local calendar day after the season's last day begins; `undefined` when the season is not active at `date`. */
export function seasonRemainingMs(id: SeasonId, date = new Date()): number | undefined {
  if (!activeSeasons(date.getFullYear(), date.getMonth() + 1, date.getDate()).includes(id)) return undefined;
  const last = seasonLastDay(id, date.getFullYear(), date.getMonth() + 1, date.getDate());
  return new Date(last.y, last.m - 1, last.d + 1).getTime() - date.getTime();
}
