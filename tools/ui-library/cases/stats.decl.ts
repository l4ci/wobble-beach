import { STAT_ICON_NAMES, STAT_NAMES, STAT_GROUP_NAMES } from '../obligations.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 12;
export const caseDecls = [
  kase('stats-stats', 'stats', 'tabs-visible'),
  kase('stats-icons', ...STAT_ICON_NAMES.map(n => `icon-${n}`), ...STAT_NAMES.map(n => `stat-${n}`), ...STAT_GROUP_NAMES.map(n => `group-${n}`), 'groups'),
  kase('stats-achievements', 'achievements', 'tab-switch'),
  kase('stats-achievement-rows', 'row-locked', 'row-in-progress', 'row-done'),
  kase('stats-achievement-no-gold', 'no-gold', 'mixed-gold', 'unpaid-gold', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'),
  kase('stats-achievement-claim', 'row-claimable', 'tier-gold', 'unpaid', 'claimed', 'claim-focus', 'pause-no-claim'),
  kase('stats-achievement-claim-offline', 'claim-offline'),
  kase('stats-purist', 'no-achievements-tab', 'ach-request-falls-back'),
  kase('stats-seasonal-wardrobe', 'seasonal-excluded'),
  kase('stats-origin', 'from-menu', 'from-pause'),
  kase('stats-achievement-filter', 'filter-all', 'filter-done', 'filter-progress', 'filter-locked'),
  kase('stats-achievement-filter-empty', 'filter-empty')
];
export const decl = caseDeclaration(caseDecls);
