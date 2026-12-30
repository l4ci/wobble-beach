import { THEME_WEEK_IDS, type SeasonId, type ThemeWeekId } from '../config/sky';
import { daysIn } from './calendar';

/**
 * The Monday (month, day) of every theme week per year (#2950); a week runs to the Sunday after it. A year without a row has
 * no weeks, and a week without a date does not run that year: every open week needs a date in each new year. The unit test
 * checks every row: Mondays, and no overlap with a holiday season (Easter moves) or another week.
 */
export const THEME_WEEKS: Readonly<Record<number, Readonly<Partial<Record<ThemeWeekId, readonly [m: number, d: number]>>>>> = {
  2027: { weekFairy: [4, 19], weekSpace: [5, 17], weekOcean: [7, 19], weekChampions: [8, 16], weekHeroes: [9, 13], weekTime: [11, 8] },
  2028: { weekFairy: [4, 24], weekSpace: [5, 15], weekOcean: [7, 17], weekChampions: [8, 14], weekHeroes: [9, 11], weekTime: [11, 6] },
};

/**
 * The sets of every week that is complete in the game, in wardrobe order; they stay on sale all year. Its balls are those of
 * `BALL_ITEMS` with the week as season, and are never part of a set: a set with one seasonal part sells only in that season.
 */
export const WEEK_SETS: Readonly<Partial<Record<ThemeWeekId, readonly string[]>>> = {
  weekFairy: ['unicorn', 'wizard', 'dragon'],
  weekSpace: ['astronaut', 'robot', 'alien'],
  weekOcean: ['olddiver', 'merfolk', 'octopus'],
  weekChampions: ['champion', 'boxer', 'racingdriver'],
  weekHeroes: ['classichero', 'moonowl', 'beetlehero', 'badgerhero', 'coloursquad'],
  weekTime: ['caveman', 'pharaoh', 'knight'],
};

/** Only these weeks run: a dated week that is not built yet would open an empty wardrobe category. */
export const OPEN_WEEKS: readonly ThemeWeekId[] = THEME_WEEK_IDS.filter(id => WEEK_SETS[id]);

/** `season` as a theme week; undefined for a holiday season. */
export const themeWeekOf = (season: SeasonId | undefined): ThemeWeekId | undefined => THEME_WEEK_IDS.find(id => id === season);

/** The theme week among `seasons`; undefined on a day without one. */
export const runningWeek = (seasons: readonly SeasonId[] = []): ThemeWeekId | undefined => seasons.map(themeWeekOf).find(week => week);

/** The sets of the theme week among `seasons`; empty on a day without one. */
export const weekSets = (seasons: readonly SeasonId[]): readonly string[] => { const week = runningWeek(seasons); return week && WEEK_SETS[week] || []; };

/** The theme week that runs on a date, among the `open` ones. */
export function themeWeekOn(y: number, m: number, d: number, open: readonly ThemeWeekId[] = OPEN_WEEKS): ThemeWeekId | undefined {
  const row = THEME_WEEKS[y];
  if (!row) return undefined;
  return open.find(id => {
    const start = row[id];
    if (!start) return false;
    const [month, monday] = start;
    const day = m === month ? d : m === month + 1 ? daysIn(y, month) + d : 0;
    return day >= monday && day <= monday + 6;
  });
}
