import { t } from '../../i18n';
import { tabRow } from './tab-row';

export type StatsTab = 'stats' | 'ach';

/**
 * The tabs over the pause list (#3076): My profile with the statistics, and the achievements. Each tab is its own screen, so `pick`
 * gets the other one only.
 */
export function statsTabs(host: HTMLElement, active: StatsTab, pick: (tab: StatsTab) => void): void {
  const tabs = [
    { id: 'stats', label: t('screens.profile.tabStats'), controls: 'm-me', elId: `${host.id}-stats` },
    { id: 'ach', label: t('screens.profile.tabAch'), controls: 'm-stats', elId: `${host.id}-ach` },
  ];
  tabRow(host, tabs, active, id => { if (id !== active) pick(id as StatsTab); });
}
