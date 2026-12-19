import { STAT_ICON_NAMES, STAT_NAMES, STAT_GROUP_NAMES, C, U, at } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 12;
export const caseDecls = [
  kase('stats-stats', 'stats', 'no-tabs'),
  kase('stats-icons', ...STAT_ICON_NAMES.map(n => `icon-${n}`), ...STAT_NAMES.map(n => `stat-${n}`), ...STAT_GROUP_NAMES.map(n => `group-${n}`), 'groups'),
  kase('stats-achievements', 'achievements', 'tab-switch', 'order-claimable', 'order-progress', 'order-complete', 'order-untouched', 'order-undiscovered'),
  kase('stats-achievement-rows', 'row-locked', 'row-in-progress', 'row-done', 'row-discoveries'),
  kase('stats-achievement-no-gold', 'no-gold', 'mixed-gold', 'unpaid-gold', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'),
  kase('stats-achievement-claim', 'row-claimable', 'tier-gold', 'unpaid', 'claimed', 'claim-focus', 'pause-no-claim'),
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
  at(`${C}stat-groups.ts`, 'ui-module', 'component module', ['groups'], ['stats-icons']),
  at(`${C}stat-icons.ts`, 'ui-module', 'component module', ['icon-net'], ['stats-icons']),
  ...STAT_ICON_NAMES.map(n => at('src/render/icons/stat-registry.ts', `state:StatIconId.${n}`, 'stat icon', [`icon-${n}`], ['stats-icons'])),
  ...STAT_ICON_NAMES.map(n => at('src/render/icons/stat-registry.ts', `registry:STAT_ICON_PATHS.${n}`, 'stat icon path', [`icon-${n}`], ['stats-icons'])),
  ...STAT_NAMES.map(n => at(`${C}stat-icons.ts`, `registry:STAT_IDS.${n}`, 'stat id', [`stat-${n}`], ['stats-icons'])),
  ...STAT_NAMES.map(n => at(`${C}stat-icons.ts`, `registry:STAT_ICON.${n}`, 'stat icon', [`stat-${n}`], ['stats-icons'])),
  ...STAT_GROUP_NAMES.flatMap(n => [at(`${C}stat-icons.ts`, `state:StatGroupId.${n}`, 'stat group', [`group-${n}`], ['stats-icons']), at(`${C}stat-icons.ts`, `registry:STAT_GROUP_ICON.${n}`, 'stat group icon', [`group-${n}`], ['stats-icons'])]),
  at('src/ui/screens/defs.ts', 'screen:m-stats', 'stats screen', ['stats', 'achievements'], ['stats-stats', 'stats-achievements']),
  at(`${C}achievement-row.ts`, 'ui-module', 'achievement row', ['row-locked', 'row-in-progress', 'row-done'], ['stats-achievement-rows']),
  // #1406: the claim button, the tier amounts and the unpaid lifetime-gold row.
  at(`${C}achievement-row.ts`, 'control:button.ach-claim', 'achievement claim button', ['row-claimable', 'claimed', 'claim-focus', 'pause-no-claim', 'claim-offline', 'no-gold', 'mixed-gold', 'unpaid-gold', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'], ['stats-achievement-claim', 'stats-achievement-claim-offline', 'stats-achievement-no-gold']),
  at('src/data/economy.ts', 'registry:ACH_TIER_GOLD.*computed', 'achievement tier gold', ['row-claimable', 'tier-gold'], ['stats-achievement-claim']),
  at('src/data/economy.ts', 'registry:ACH_UNPAID.goldearned', 'unpaid achievement', ['unpaid'], ['stats-achievement-claim']),
  at(`${U}stats.ts`, 'state:StatsTab.stats', 'stats tab', ['stats'], ['stats-stats']),
  at(`${U}stats.ts`, 'state:StatsTab.ach', 'stats tab', ['achievements'], ['stats-achievements']),
  at(`${U}stats.ts`, 'state:StatsFrom.menu', 'stats origin', ['from-menu'], ['stats-origin']),
  at(`${U}stats.ts`, 'control:select#pf-achfilter', 'achievement filter', ['filter-all', 'filter-done', 'filter-progress', 'filter-locked', 'filter-empty'], ['stats-achievement-filter', 'stats-achievement-filter-empty']),
  at(`${U}stats.ts`, 'state:StatsFrom.pause', 'stats origin', ['from-pause'], ['stats-origin']),
  // #2325 T4: "All my statistics" on the own profile card.
  at(`${U}stats.ts`, 'state:StatsFrom.card', 'stats origin', ['from-card'], ['stats-origin']),
];
