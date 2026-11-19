import { icon } from './icon';
import { registry } from '../../render/icons/stat-registry';
import type { StatIconId } from '../../render/icons/stat-registry';
export { STAT_ICON_PATHS } from '../../render/icons/stat-registry';
export type { StatIconId } from '../../render/icons/stat-registry';

/** The fourteen stats (keys of the `screens.stat.*` texts) and the icon of each. */
export const STAT_IDS = ['games', 'wins', 'losses', 'streak', 'winRate', 'points', 'touches', 'smashes', 'faults', 'rally', 'botWins', 'tournaments', 'time', 'gold'] as const;
export type StatId = typeof STAT_IDS[number];

export const STAT_ICON: Readonly<Record<StatId, StatIconId>> = {
  games: 'games', wins: 'wins', losses: 'losses', streak: 'streak', winRate: 'rate',
  points: 'points', touches: 'touches', smashes: 'smash', faults: 'fault', rally: 'rally',
  botWins: 'bot', tournaments: 'bracket', time: 'clock', gold: 'coin',
};

export type StatGroupId = 'match' | 'play' | 'foe' | 'time';
export const STAT_GROUP_ICON: Readonly<Record<StatGroupId, StatIconId>> = { match: 'net', play: 'ball', foe: 'shield', time: 'glass' };

/** Decorative SVG (`aria-hidden`); the label beside it names the value. Size and colour come from CSS (`.stat-icon`). */
export function statIcon(id: StatIconId): string {
  return icon(`stat:${id}`, registry, { inheritStyle: true });
}
