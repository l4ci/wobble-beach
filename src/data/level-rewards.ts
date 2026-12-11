/** Gold paid for reaching a level: `LEVEL_GOLD × level`. */
export const LEVEL_GOLD = 20;
/** Distance between gold-only milestones after the first one. */
export const MILESTONE_STEP = 10;
/** First level that pays double level gold. */
export const MILESTONE_GOLD_START = 45;
/** Level → id of the cosmetic that level unlocks. The shop never sells these. */
export const MILESTONE_ITEMS: Readonly<Record<number, string>> = { 5: 'headband:gold', 15: 'cap:gold', 25: 'wizard:gold', 35: 'crown:gold' };

/** Original thresholds of moved hats: eligibility to retain a client-granted hat, never to grant a new one. */
export const LEGACY_MILESTONE_LEVELS: Readonly<Record<string, number>> = { 'cap:gold': 10, 'wizard:gold': 15, 'crown:gold': 20 };
