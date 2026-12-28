/** Time of day of a set; random per set, then fixed. Noon is the legacy state. Lives here so `net` may check it in the handshake. */
export type Daytime = 'dawn' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'deepnight';
export const DAYTIMES: readonly Daytime[] = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];

/** Holiday seasons whose decoration the date triggers (`data/seasons.ts`). */
export type HolidayId = 'newYear' | 'valentine' | 'stPatrick' | 'easter' | 'midsummer' | 'halloween' | 'christmas' | 'winter';
export const HOLIDAY_IDS: readonly HolidayId[] = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'];
/** Theme weeks (#2950): short seasons with their own dates (`data/theme-weeks.ts`) and no decoration in the sky or on the sand. */
export type ThemeWeekId = 'weekFairy' | 'weekSpace' | 'weekOcean' | 'weekChampions' | 'weekHeroes' | 'weekTime';
export const THEME_WEEK_IDS: readonly ThemeWeekId[] = ['weekFairy', 'weekSpace', 'weekOcean', 'weekChampions', 'weekHeroes', 'weekTime'];
/** Everything with a sale window. */
export type SeasonId = HolidayId | ThemeWeekId;
export const SEASON_IDS: readonly SeasonId[] = [...HOLIDAY_IDS, ...THEME_WEEK_IDS];
