import type { LeaderboardMe, RankedMode } from '@wobble/shared/protocol';
import type { LeaderboardView } from '../contracts/leaderboard';
import { t } from '../../i18n';

/** A leaderboard position, or the idle window of an inactive standing (#1699). */
export type ProfileRank = number | { idleDays: number };
/** A rank and the ranked mode it names (#2926); `mode` null: the player has no Turbo rating, so Classic is just "the rank". */
export interface ModeRank { readonly mode: RankedMode | null; readonly rank: ProfileRank }

/** Whether the server has Ranked Turbo on (#2926): only then a leaderboard reply carries `modes`. False before the first reply. */
export const hasRankedModes = (view: LeaderboardView | null | undefined): boolean => !!view?.reply?.modes;

/** The name of a ranked mode, the same in every language. */
export const modeName = (mode: RankedMode): string => t(mode === 'turbo' ? 'menu.online.rankedTurbo' : 'menu.online.rankedClassic');

const standing = (me: LeaderboardMe, idleDays: number): ProfileRank | null =>
  me.state === 'inactive' ? { idleDays } : me.state === 'listed' ? me.row.rank : null;

/**
 * The leaderboard standings of a profile, only for the board profile: the rank while listed, or the idle window while inactive, Classic
 * before Turbo. The modes have names only for a player with a Turbo rating (#2926).
 */
export function profileRanks(view: LeaderboardView | null, boardProfileId: string | null, profileId: string): ModeRank[] {
  const reply = view?.reply;
  if (!reply || boardProfileId !== profileId) return [];
  const { classic, turbo } = reply.modes ?? { classic: reply.me, turbo: null };
  const named = turbo !== null && turbo.state !== 'unrated' && turbo.state !== 'guest';
  const of = (mode: RankedMode, me: LeaderboardMe | null): ModeRank[] => {
    const rank = me && standing(me, reply.activeDays);
    return rank === null ? [] : [{ mode: named ? mode : null, rank }];
  };
  return [...of('classic', classic), ...of('turbo', turbo)];
}

/** Where only one rank has room (#2926): the place in the mode played last, else the place in the other one. An inactive standing has no place. */
export function onePlace(ranks: readonly ModeRank[], last: RankedMode | null): ModeRank | null {
  const places = ranks.filter(r => typeof r.rank === 'number');
  return places.find(r => r.mode === last) ?? places[0] ?? null;
}

/** Inactive (#1699): a short label fits a narrow column; `rankTitle` and the board's own line give the reason and the way back. */
export function rankLabel({ mode, rank }: ModeRank): string {
  if (typeof rank === 'number') return mode ? t('screens.profile.rankIn', { mode: modeName(mode), rank }) : t('screens.profile.rank', { rank });
  return mode ? t('screens.profile.inactiveIn', { mode: modeName(mode) }) : t('screens.profile.rankInactive');
}
export function rankTitle({ mode, rank }: ModeRank): string {
  if (typeof rank === 'number') return '';
  return mode ? t('screens.leaderboard.meIdleIn', { mode: modeName(mode), days: rank.idleDays }) : t('screens.leaderboard.meInactive', { days: rank.idleDays });
}
