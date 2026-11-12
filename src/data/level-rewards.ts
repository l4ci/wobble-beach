/** Gold paid for reaching a level: `LEVEL_GOLD × level`. */
export const LEVEL_GOLD = 20;
/** Milestone levels that pay double gold while no cosmetic is defined for them (levels above 20, every 10th). */
export const MILESTONE_STEP = 10;
/** Level → id of the cosmetic that level unlocks. The shop never sells these. */
export const MILESTONE_ITEMS: Readonly<Record<number, string>> = { 5: 'headband:gold', 10: 'cap:gold', 15: 'wizard:gold', 20: 'crown:gold' };
