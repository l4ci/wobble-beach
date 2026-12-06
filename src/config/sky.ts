/** Time of day of a set; random per set, then fixed. Noon is the legacy state. Lives here so `net` may check it in the handshake. */
export type Daytime = 'dawn' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'deepnight';
export const DAYTIMES: readonly Daytime[] = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];

/** Holiday seasons whose decoration the date triggers (`data/seasons.ts`). */
export type SeasonId = 'newYear' | 'valentine' | 'stPatrick' | 'easter' | 'midsummer' | 'halloween' | 'christmas' | 'winter';
export const SEASON_IDS: readonly SeasonId[] = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'];
