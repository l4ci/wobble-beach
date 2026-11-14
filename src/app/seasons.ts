import { activeSeasons, type SeasonId } from '../data/seasons';

interface Deps {
  /** The current date; the calendar season is derived from it. */
  now(): Date;
  /** The host's seasons while an online match runs, else undefined. */
  onlineSeasons(): readonly SeasonId[] | undefined;
}

export interface Seasons {
  /** Online sky first, then the debug pin, then the calendar. */
  current(): readonly SeasonId[];
  /** Recompute the calendar seasons from the clock (once per set). */
  refresh(): void;
  /** Debug hook: pin one season, or `null` to pin none (empty list). */
  pin(id: SeasonId | null): void;
}

export function createSeasons(deps: Deps): Seasons {
  let calendar: readonly SeasonId[] = [];
  let pinned: readonly SeasonId[] | undefined;
  const refresh = (): void => {
    const date = deps.now();
    calendar = activeSeasons(date.getFullYear(), date.getMonth() + 1, date.getDate());
  };
  refresh();
  return {
    current: () => deps.onlineSeasons() ?? pinned ?? calendar,
    refresh,
    pin: id => { pinned = id === null ? [] : [id]; },
  };
}

/** Fresh local calendar for acquisitions; online scenery and debug pins never extend a sale. */
export function itemSeasons(date = new Date()): readonly SeasonId[] {
  return activeSeasons(date.getFullYear(), date.getMonth() + 1, date.getDate());
}
