import { STAT_ICON_NAMES, C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 12;
export const caseDecls = [
  kase('stats-stats', 'stats', 'no-tabs', 'wins', 'chips', 'play', 'opponents'),
  kase('stats-empty', 'empty', 'empty-pause'),
  kase('stats-numbers', 'high', 'no-result', 'only-wins', 'only-losses'),
  kase('stats-icons', ...STAT_ICON_NAMES.map(n => `icon-${n}`)),
  kase('stats-achievements', 'achievements', 'tab-switch', 'order-claimable', 'order-progress', 'order-complete', 'order-untouched', 'order-undiscovered'),
  kase('stats-achievement-rows', 'row-locked', 'row-in-progress', 'row-done', 'row-discoveries', 'row-not-in-run'),
  kase('stats-achievement-run-wins', 'run-wins-none', 'run-wins-1', 'run-wins-10', 'run-wins-100'),
  kase('stats-achievement-no-gold', 'server-behind', 'mixed-gold', 'server-count', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'),
  kase('stats-achievement-claim', 'row-claimable', 'tier-gold', 'reported-gold', 'claimed', 'claim-focus', 'pause-no-claim'),
  kase('stats-achievement-claim-offline', 'claim-offline'),
  kase('stats-purist', 'no-achievements-tab', 'ach-request-falls-back'),
  kase('stats-seasonal-wardrobe', 'seasonal-excluded'),
  kase('stats-origin', 'from-menu', 'from-pause', 'from-card'),
  kase('stats-achievement-filter', 'filter-all', 'filter-done', 'filter-progress', 'filter-locked'),
  kase('stats-achievement-filter-empty', 'filter-empty')
];
export const decl = caseDeclaration(caseDecls);

/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${U}stats.ts`, 'ui-module', 'screen module', ['stats'], ['stats-stats']),
  at(`${C}stats-overview.ts`, 'ui-module', 'component module', ['wins', 'chips', 'play', 'opponents', 'empty', 'high'], ['stats-stats', 'stats-empty', 'stats-numbers']),
  at(`${C}stats-overview.ts`, 'control:button#st-play', 'way to the Play menu', ['empty', 'empty-pause'], ['stats-empty']),
  at(`${C}stat-tile.ts`, 'ui-module', 'component module', ['icon-points'], ['stats-icons']),
  at(`${C}stat-icons.ts`, 'ui-module', 'component module', ['icon-net'], ['stats-icons']),
  ...STAT_ICON_NAMES.map(n => at('src/render/icons/stat-registry.ts', `state:StatIconId.${n}`, 'stat icon', [`icon-${n}`], ['stats-icons'])),
  ...STAT_ICON_NAMES.map(n => at('src/render/icons/stat-registry.ts', `registry:STAT_ICON_PATHS.${n}`, 'stat icon path', [`icon-${n}`], ['stats-icons'])),
  at('src/ui/screens/defs.ts', 'screen:m-stats', 'stats screen', ['stats', 'achievements'], ['stats-stats', 'stats-achievements']),
  at(`${C}achievement-row.ts`, 'ui-module', 'achievement row', ['row-locked', 'row-in-progress', 'row-done', 'row-not-in-run'], ['stats-achievement-rows']),
  // #1406, #2937: the claim button, the tier amounts and the smaller amounts of what only the game can report.
  at(`${C}achievement-row.ts`, 'control:button.ach-claim', 'achievement claim button', ['row-claimable', 'claimed', 'claim-focus', 'pause-no-claim', 'claim-offline', 'server-behind', 'mixed-gold', 'server-count', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'], ['stats-achievement-claim', 'stats-achievement-claim-offline', 'stats-achievement-no-gold']),
  at('src/data/economy.ts', 'registry:ACH_TIER_GOLD.*computed', 'achievement tier gold', ['row-claimable', 'tier-gold'], ['stats-achievement-claim']),
  at(`${U}stats.ts`, 'state:StatsTab.stats', 'stats tab', ['stats'], ['stats-stats']),
  at(`${U}stats.ts`, 'state:StatsTab.ach', 'stats tab', ['achievements'], ['stats-achievements']),
  at(`${U}stats.ts`, 'state:StatsFrom.menu', 'stats origin', ['from-menu'], ['stats-origin']),
  at(`${U}stats.ts`, 'control:select#pf-achfilter', 'achievement filter', ['filter-all', 'filter-done', 'filter-progress', 'filter-locked', 'filter-empty'], ['stats-achievement-filter', 'stats-achievement-filter-empty']),
  at(`${U}stats.ts`, 'state:StatsFrom.pause', 'stats origin', ['from-pause'], ['stats-origin']),
  // #2325 T4: "All my statistics" on the own profile card.
  at(`${U}stats.ts`, 'state:StatsFrom.card', 'stats origin', ['from-card'], ['stats-origin']),
];
