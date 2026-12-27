import { describe, expect, it } from 'vitest';
import { onePlace, profileRanks, rankLabel as labelOf, rankTitle as titleOf, type ProfileRank } from '../../../src/ui/components/profile-rank';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe } from '@wobble/shared/protocol';
import { t } from '../../../src/i18n';

const view = (me: LeaderboardMe, status: LeaderboardView['status'] = 'ready'): LeaderboardView => ({ status, reply: { top: [], me, asOf: 1, activeDays: 30, regional: [] } });
const listed = (rank: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Malik', country: 'DE', rating: 1500, games: 20, provisional: false, you: true } });
/** Without a Turbo rating there is one rank without a mode (#2926). */
const profileRank = (...args: Parameters<typeof profileRanks>): ProfileRank | null => { const ranks = profileRanks(...args); expect(ranks.every(r => r.mode === null)).toBe(true); return ranks[0]?.rank ?? null; };
const rankLabel = (rank: ProfileRank): string => labelOf({ mode: null, rank });
const rankTitle = (rank: ProfileRank): string => titleOf({ mode: null, rank });

describe('profileRank (#1334 AC-3)', () => {
  it('is the listed rank for the board profile', () => {
    expect(profileRank(view(listed(12)), 'p1', 'p1')).toBe(12);
    expect(profileRank(view(listed(140)), 'p1', 'p1')).toBe(140);
  });
  it('is null for another profile than the board profile', () => {
    expect(profileRank(view(listed(12)), 'p2', 'p1')).toBeNull();
    expect(profileRank(view(listed(12)), null, 'p1')).toBeNull();
  });
  it('is null when not listed or no reply', () => {
    expect(profileRank(view({ state: 'hidden', rating: 1, games: 1, provisional: true }), 'p1', 'p1')).toBeNull();
    expect(profileRank(view({ state: 'unrated' }), 'p1', 'p1')).toBeNull();
    expect(profileRank({ status: 'loading', reply: null }, 'p1', 'p1')).toBeNull();
    expect(profileRank(view({ state: 'guest' }), 'p1', 'p1')).toBeNull();
    expect(profileRank(null, 'p1', 'p1')).toBeNull();
  });
});

describe('rank words', () => {
  it('names the rank, without a title', () => {
    expect(rankLabel(12)).toBe(t('screens.profile.rank', { rank: 12 }));
    expect(rankLabel(12)).toContain('12');
    expect(rankTitle(12)).toBe('');
  });
});

describe('rank of an inactive player (#1699 AC-11)', () => {
  const idle: LeaderboardMe = { state: 'inactive', rating: 1500, games: 20, provisional: false, hidden: false };
  it('is the inactive standing with the day count, for the board profile only', () => {
    expect(profileRank(view(idle), 'p1', 'p1')).toEqual({ idleDays: 30 });
    expect(profileRank(view(idle), 'p2', 'p1')).toBeNull();
  });
  it('shows a short "no rank" label that fits the narrow column; the reason and how to return are its title and the board\'s own line', () => {
    const label = rankLabel({ idleDays: 30 });
    expect(label).toBe(t('screens.profile.rankInactive'));
    expect(label.length).toBeLessThanOrEqual(24);
    expect(rankTitle({ idleDays: 30 })).toBe(t('screens.leaderboard.meInactive', { days: 30 }));
  });
});

describe('ranks in Classic and Turbo (#2926)', () => {
  const idle: LeaderboardMe = { state: 'inactive', rating: 1500, games: 20, provisional: false, hidden: false };
  const both = (classic: LeaderboardMe, turbo: LeaderboardMe): LeaderboardView => ({ status: 'ready', reply: { top: [], me: turbo, asOf: 1, activeDays: 30, regional: [], mode: 'turbo', modes: { classic, turbo } } });
  const labels = (classic: LeaderboardMe, turbo: LeaderboardMe): string[] => profileRanks(both(classic, turbo), 'p1', 'p1').map(labelOf);
  it('names both, Classic first, whichever board was read last', () => {
    expect(labels(listed(3), listed(5))).toEqual(['Classic #3', 'Turbo #5']);
    expect(labels({ state: 'unrated' }, listed(5))).toEqual(['Turbo #5']);
  });
  it('a player without a Turbo match reads the words of today, although the server has Turbo on', () => {
    expect(labels(listed(3), { state: 'unrated' })).toEqual([t('screens.profile.rank', { rank: 3 })]);
    expect(labels(idle, { state: 'unrated' })).toEqual([t('screens.profile.rankInactive')]);
    expect(labels({ state: 'unrated' }, { state: 'unrated' })).toEqual([]);
  });
  it('an inactive mode says so, with the reason as its title', () => {
    expect(labels(idle, listed(5))).toEqual([t('screens.profile.inactiveIn', { mode: 'Classic' }), 'Turbo #5']);
    expect(titleOf({ mode: 'classic', rank: { idleDays: 30 } })).toBe(t('screens.leaderboard.meIdleIn', { mode: 'Classic', days: 30 }));
  });
  it('one place: the mode played last, else the other one, never an inactive one', () => {
    const ranks = profileRanks(both(listed(3), listed(5)), 'p1', 'p1');
    expect([onePlace(ranks, 'turbo')?.rank, onePlace(ranks, 'classic')?.rank, onePlace(ranks, null)?.rank]).toEqual([5, 3, 3]);
    expect(onePlace(profileRanks(both(idle, listed(5)), 'p1', 'p1'), 'classic')).toEqual({ mode: 'turbo', rank: 5 });
    expect(onePlace(profileRanks(both(listed(3), { state: 'unrated' }), 'p1', 'p1'), 'turbo')).toEqual({ mode: null, rank: 3 });
    expect(onePlace([], 'turbo')).toBeNull();
  });
});
