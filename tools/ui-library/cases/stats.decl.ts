import { C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 12;
export const caseDecls = [
  kase('stats-stats', 'stats', 'wins', 'facts', 'highlights', 'play', 'opponents', 'pause'),
  kase('stats-empty', 'empty', 'empty-pause'),
  kase('stats-numbers', 'high', 'no-result', 'only-wins', 'only-losses'),
  kase('stats-achievements', 'achievements', 'claim-all', 'order-claimable', 'order-progress', 'order-complete', 'order-untouched', 'order-undiscovered'),
  kase('stats-achievement-rows', 'row-locked', 'row-in-progress', 'row-done', 'row-discoveries', 'row-not-in-run', 'row-open', 'row-secret'),
  kase('stats-achievement-run-wins', 'run-wins-none', 'run-wins-1', 'run-wins-10', 'run-wins-100'),
  kase('stats-achievement-no-gold', 'server-behind', 'mixed-gold', 'server-count', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'),
  kase('stats-achievement-claim', 'row-claimable', 'tier-gold', 'reported-gold', 'claimed', 'claim-focus', 'pause-no-claim'),
  kase('stats-achievement-claim-offline', 'claim-offline'),
  kase('stats-purist', 'every-number'),
  kase('stats-seasonal-wardrobe', 'seasonal-excluded'),
  kase('stats-origin', 'from-menu', 'from-pause'),
  kase('stats-achievement-filter', 'filter-all', 'filter-done', 'filter-progress', 'filter-locked'),
  kase('stats-achievement-filter-empty', 'filter-empty')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}achievement-list.ts`, 'ui-module', 'achievement list', ['achievements'], ['stats-achievements']),
  at(`${C}stats-overview.ts`, 'ui-module', 'component module', ['wins', 'facts', 'play', 'opponents', 'empty', 'high'], ['stats-stats', 'stats-empty', 'stats-numbers']),
  at(`${C}stats-overview.ts`, 'state:NumbersTab.highlights', 'the highlight tiles', ['highlights'], ['stats-stats']),
  at(`${C}stats-overview.ts`, 'state:NumbersTab.all', 'every number', ['play', 'opponents'], ['stats-stats']),
  at(`${C}stats-overview.ts`, 'control:button#st-play', 'way to the Play menu', ['empty', 'empty-pause'], ['stats-empty']),
  at(`${C}achievement-row.ts`, 'ui-module', 'achievement row', ['row-locked', 'row-in-progress', 'row-done', 'row-not-in-run', 'row-secret'], ['stats-achievement-rows']),
  // #1406, #2937: the claim button, the tier amounts and the smaller amounts of what only the game can report.
  at(`${C}achievement-row.ts`, 'control:button.ach-claim', 'achievement claim button', ['row-claimable', 'claimed', 'claim-focus', 'pause-no-claim', 'claim-offline', 'server-behind', 'mixed-gold', 'server-count', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'], ['stats-achievement-claim', 'stats-achievement-claim-offline', 'stats-achievement-no-gold']),
  at('src/data/economy.ts', 'registry:ACH_TIER_GOLD.*computed', 'achievement tier gold', ['row-claimable', 'tier-gold'], ['stats-achievement-claim']),
  at('src/data/economy.ts', 'registry:ACH_SETS_TIER_GOLD.*computed', 'gold of the complete sets steps', ['row-claimable', 'tier-gold'], ['stats-achievement-claim']),
  at(`${U}own-profile.ts`, 'state:OwnProfileFrom.menu', 'My profile origin', ['stats'], ['stats-stats']),
  at(`${U}own-profile.ts`, 'state:OwnProfileFrom.pause', 'My profile origin', ['pause'], ['stats-stats']),
  at(`${C}achievement-list.ts`, 'control:button#pf-claimall', 'claims every open achievement reward (#3255)', ['claim-all'], ['stats-achievements']),
  at(`${C}achievement-row.ts`, 'control:button.ach-hit', 'achievement row that opens its detail (#3255)', ['row-open'], ['stats-achievement-rows']),
  at(`${C}achievement-list.ts`, 'control:button#pf-achall', 'sets the filter back to all (#3253)', ['filter-empty'], ['stats-achievement-filter-empty']),
  at(`${C}achievement-list.ts`, 'control:select#pf-achfilter', 'achievement filter', ['filter-all', 'filter-done', 'filter-progress', 'filter-locked', 'filter-empty'], ['stats-achievement-filter', 'stats-achievement-filter-empty']),
];
