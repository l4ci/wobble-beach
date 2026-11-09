/** Tageszeit eines Satzes; pro Satz zufällig, dann fest. Mittag ist der Legacy-Stand. Hier, damit `net` sie im Handshake prüfen darf. */
export type Daytime = 'dawn' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'deepnight';
export const DAYTIMES: readonly Daytime[] = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];

/** Festzeiten, deren Dekoration das Datum auslöst (`data/seasons.ts`). */
export type SeasonId = 'newYear' | 'valentine' | 'stPatrick' | 'easter' | 'midsummer' | 'halloween' | 'christmas' | 'winter';
export const SEASON_IDS: readonly SeasonId[] = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'];
