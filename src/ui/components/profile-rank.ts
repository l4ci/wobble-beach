import type { LeaderboardView } from '../contracts/leaderboard';
import { t } from '../../i18n';

/** A leaderboard position, or the idle window of an inactive standing (#1699). */
export type ProfileRank = number | { idleDays: number };

/** The leaderboard standing of a profile, only for the board profile: the rank while listed, or the idle window while inactive. */
export function profileRank(view: LeaderboardView | null, boardProfileId: string | null, profileId: string): ProfileRank | null {
  const reply = view?.reply;
  if (!reply || boardProfileId !== profileId) return null;
  if (reply.me.state === 'inactive') return { idleDays: reply.activeDays };
  return reply.me.state === 'listed' ? reply.me.row.rank : null;
}

/** Inactive (#1699): a short label fits a narrow column; `rankTitle` and the board's own line give the reason and the way back. */
export const rankLabel = (rank: ProfileRank): string => typeof rank === 'number' ? t('screens.profile.rank', { rank }) : t('screens.profile.rankInactive');
export const rankTitle = (rank: ProfileRank): string => typeof rank === 'number' ? '' : t('screens.leaderboard.meInactive', { days: rank.idleDays });
