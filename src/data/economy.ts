// Economy-Tabelle (Zahlen auf #16 abgenommen). Alle Beträge vor Faktor.
// XP-Gewichte (#107): Spiel- und Siegbonus tragen den Großteil, Punkte und Schmetterbälle nur wenig. So liegt ein hoher
// Leicht-Sieg (30 Punkte, 15 Schmetterbälle: 85 XP) unter einem schwächsten Mittel-Sieg (Turbo, 10 Punkte: 100 XP), und das
// erste Match eines frischen Profils landet bei Leicht auf Level 1, bei Mittel auf 2 und bei Schwer auf höchstens 3.
export const XP_PER_POINT = 2;
export const XP_PER_SMASH = 2;
export const XP_PER_GAME = 40;
export const XP_WIN_BONUS = 40;
export const GOLD_PER_POINT = 1;
/** Points per set of a full match (#1048): a shorter custom target pays the flat match XP pro rata and does not advance the reward streak. */
export const FULL_MATCH_POINTS = 15;
/** Extra je tatsächlich gewonnenem Satz, für beide Seiten, nach effektivem Punktziel. */
export const SET_EXTRA_BY_TARGET: Readonly<Record<number, number>> = { 5: 1, 10: 3, 15: 5, 21: 8, 25: 10 };
/** Satz-Extra für ein Punktziel außerhalb der Tabelle. */
export const SET_EXTRA = 5;
/** Extra nur für den Matchsieger. */
export const GAME_EXTRA = 10;
/** Least gold for the declared winner of an AFK end, even before any set was finished (#282). */
export const AFK_WINNER_MIN_GOLD = 20;
/** Gold für Platz 1 eines Turniers. */
export const GOLD_TOURNAMENT_WIN = 60;
/** Gold of an achievement tier by its position (tier 1 to 4); a later tier pays the last value (#1406). */
export const ACH_TIER_GOLD: readonly number[] = [20, 50, 100, 200];
/** Gold of the one tier of a hidden achievement. */
export const ACH_HIDDEN_GOLD = 50;
/** Achievements that pay no gold: earning gold must not pay gold. */
export const ACH_UNPAID: readonly string[] = ['goldearned'];
/** Faktor auf Gold und XP je Bot-Stufe (Index in DIFF: Leicht, Mittel, Schwer). */
export const BOT_FACTOR: readonly number[] = [0.5, 1, 1.5];
/** Level L beginnt bei LEVEL_STEP · (L−1)² XP. */
export const LEVEL_STEP = 100;
