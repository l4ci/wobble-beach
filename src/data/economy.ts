// Economy-Tabelle (Zahlen auf #16 abgenommen). Alle Beträge vor Faktor.
export const XP_PER_POINT = 10;
export const XP_PER_SMASH = 10;
export const XP_PER_GAME = 50;
export const XP_WIN_BONUS = 50;
export const GOLD_PER_WIN = 20;
/** Gold für Platz 1 eines Turniers. */
export const GOLD_TOURNAMENT_WIN = 60;
/** Faktor auf Gold und XP je Bot-Stufe (Index in DIFF: Leicht, Mittel, Schwer). */
export const BOT_FACTOR: readonly number[] = [0.5, 1, 1.5];
/** Level L beginnt bei LEVEL_STEP · (L−1)² XP. */
export const LEVEL_STEP = 100;
