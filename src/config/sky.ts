/** Time of day of a set; random per set, then fixed. Noon is the legacy state. Lives here so `net` may check it in the handshake. */
export type Daytime = 'dawn' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'deepnight';
export const DAYTIMES: readonly Daytime[] = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];

/** Holiday seasons whose decoration the date triggers (`data/seasons.ts`). */
export type HolidayId = 'newYear' | 'valentine' | 'stPatrick' | 'easter' | 'midsummer' | 'halloween' | 'christmas' | 'winter';
export const HOLIDAY_IDS: readonly HolidayId[] = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'];
/** Theme weeks (#2950): short seasons with their own dates (`data/theme-weeks.ts`) and no decoration in the sky or on the sand. */
export type ThemeWeekId = 'weekFairy' | 'weekSpace' | 'weekOcean' | 'weekChampions' | 'weekHeroes' | 'weekTime';
export const THEME_WEEK_IDS: readonly ThemeWeekId[] = ['weekFairy', 'weekSpace', 'weekOcean', 'weekChampions', 'weekHeroes', 'weekTime'];
/** Spring, summer and autumn (#3143): three months each, with a sale window but no decoration. Winter has one, so it is a `HolidayId`. */
export type QuarterId = 'spring' | 'summer' | 'autumn';
export const QUARTER_IDS: readonly QuarterId[] = ['spring', 'summer', 'autumn'];
/** Everything with a sale window. */
export type SeasonId = HolidayId | ThemeWeekId | QuarterId;
export const SEASON_IDS: readonly SeasonId[] = [...HOLIDAY_IDS, ...THEME_WEEK_IDS, ...QUARTER_IDS];
/**
 * The seasons a match names in its handshake, its live view and its replay. An older build refuses a replay with a name it does not know,
 * and a match needs nothing of spring, summer and autumn: they decorate nothing.
 */
export const matchSeasonIds = (seasons: readonly SeasonId[]): SeasonId[] => seasons.filter(id => !QUARTER_IDS.some(quarter => quarter === id));
