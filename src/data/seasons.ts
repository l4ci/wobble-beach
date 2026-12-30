/** Local calendar dates use month numbers 1–12. The app owns the clock. */
import type { SeasonId, ThemeWeekId } from '../config/sky';
import { daysIn, type CalendarDay } from './calendar';
import { OPEN_WEEKS, themeWeekOn } from './theme-weeks';

export { HOLIDAY_IDS, QUARTER_IDS, SEASON_IDS, THEME_WEEK_IDS, type HolidayId, type QuarterId, type SeasonId, type ThemeWeekId } from '../config/sky';
export type { CalendarDay } from './calendar';

/** Western Easter Sunday, using the anonymous Gregorian computus. */
export function easterSunday(y: number): { m: number; d: number } {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const n = Math.floor((a + 11 * h + 22 * l) / 451);
  const date = h + l - 7 * n + 114;
  return { m: Math.floor(date / 31), d: date % 31 + 1 };
}

/**
 * Inclusive festive windows (#1735): every holiday season lasts at least 14 days and ends on or just after its day. Seasons can
 * overlap; all of them are active then. The list puts the later-starting season first, so it wins the scene (the first season
 * that swaps a scenery type wins). Shop and scene use the same windows; deterministic and browser-free.
 * A theme week (#2950) is a season of seven days between the holidays; `openWeeks` are the ones that run.
 * Winter, spring, summer and autumn (#3143) fill the year, so a season runs on every day. They stand after the holidays and the theme weeks.
 */
export function activeSeasons(y: number, m: number, d: number, openWeeks: readonly ThemeWeekId[] = OPEN_WEEKS): SeasonId[] {
  const seasons: SeasonId[] = [];
  if ((m === 12 && d >= 26) || (m === 1 && d <= 8)) seasons.push('newYear');
  if (m === 2 && d <= 14) seasons.push('valentine');
  const easter = easterSunday(y);
  // Easter and its window fall only in March/April. A March-relative day handles month rollover. The 14 days up to Easter
  // Monday start March 10 at the earliest, always after St Patrick's window, so Easter comes first.
  const relativeDay = m === 3 ? d : m === 4 ? 31 + d : -100;
  const easterDay = easter.m === 3 ? easter.d : 31 + easter.d;
  if (relativeDay >= easterDay - 12 && relativeDay <= easterDay + 1) seasons.push('easter');
  if (m === 3 && d >= 4 && d <= 17) seasons.push('stPatrick');
  if (m === 6 && d >= 14 && d <= 27) seasons.push('midsummer');
  if (m === 10 && d >= 18) seasons.push('halloween');
  if (m === 12 && d >= 13 && d <= 26) seasons.push('christmas');
  if (m === 12 || m === 1 || m === 2) seasons.push('winter');
  const week = themeWeekOn(y, m, d, openWeeks);
  if (week) seasons.push(week);
  if (m >= 3 && m <= 5) seasons.push('spring');
  if (m >= 6 && m <= 8) seasons.push('summer');
  if (m >= 9 && m <= 11) seasons.push('autumn');
  return seasons;
}

/** Last calendar day of the run of days on which season `id` is active, counted from the given day (which must be in season). */
export function seasonLastDay(id: SeasonId, y: number, m: number, d: number): CalendarDay {
  let day: CalendarDay = { y, m, d };
  // The longest windows are the seasons of three months (about 92 days); the bound only guards against a day that is not in season.
  for (let step = 0; step < 366; step++) {
    const last = daysIn(day.y, day.m);
    const next: CalendarDay = day.d < last ? { ...day, d: day.d + 1 } : day.m < 12 ? { y: day.y, m: day.m + 1, d: 1 } : { y: day.y + 1, m: 1, d: 1 };
    if (!activeSeasons(next.y, next.m, next.d).includes(id)) return day;
    day = next;
  }
  return day;
}
