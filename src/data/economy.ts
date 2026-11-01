// Economy-Tabelle (Zahlen auf #16 abgenommen). Alle Beträge vor Faktor.
// XP-Gewichte (#107): Spiel- und Siegbonus tragen den Großteil, Punkte und Schmetterbälle nur wenig. So liegt ein hoher
// Leicht-Sieg (30 Punkte, 15 Schmetterbälle: 85 XP) unter einem schwächsten Mittel-Sieg (Turbo, 10 Punkte: 100 XP), und das
// erste Match eines frischen Profils landet bei Leicht auf Level 1, bei Mittel auf 2 und bei Schwer auf höchstens 3.
export const XP_PER_POINT = 2;
export const XP_PER_SMASH = 2;
export const XP_PER_GAME = 40;
export const XP_WIN_BONUS = 40;
export const GOLD_PER_WIN = 20;
/** Gold für Platz 1 eines Turniers. */
export const GOLD_TOURNAMENT_WIN = 60;
/** Serienbonus (#114): Anteil eines Einzelsieg-Golds, den der Sieger einer Serie (Bo3, Custom-Sätze > 1) obendrauf bekommt. */
export const SERIES_BONUS = 0.5;
/** Faktor auf Gold und XP je Bot-Stufe (Index in DIFF: Leicht, Mittel, Schwer). */
export const BOT_FACTOR: readonly number[] = [0.5, 1, 1.5];
/** Level L beginnt bei LEVEL_STEP · (L−1)² XP. */
export const LEVEL_STEP = 100;
