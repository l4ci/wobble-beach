import type { ThemeWeekId } from '../config/sky';
import { daysIn } from './calendar';

/**
 * The Monday (month, day) of every theme week per year (#2950); a week runs to the Sunday after it. A year without a row has
 * no weeks. The unit test checks every row: Mondays, and no overlap with a holiday season (Easter moves) or another week.
 */
export const THEME_WEEKS: Readonly<Record<number, Readonly<Record<ThemeWeekId, readonly [m: number, d: number]>>>> = {
  2027: { weekFairy: [4, 19], weekSpace: [5, 17], weekOcean: [7, 19], weekChampions: [8, 16], weekHeroes: [9, 13], weekTime: [11, 8] },
};

/**
 * The weeks that are complete in the game (ball and sets). Only these run: a dated week that is not built yet would otherwise
 * open an empty wardrobe category.
 */
export const OPEN_WEEKS: readonly ThemeWeekId[] = [];

/** The theme week that runs on a date, among the `open` ones. */
export function themeWeekOn(y: number, m: number, d: number, open: readonly ThemeWeekId[] = OPEN_WEEKS): ThemeWeekId | undefined {
  const row = THEME_WEEKS[y];
  if (!row) return undefined;
  return open.find(id => {
    const [month, monday] = row[id];
    const day = m === month ? d : m === month + 1 ? daysIn(y, month) + d : 0;
    return day >= monday && day <= monday + 6;
  });
}
