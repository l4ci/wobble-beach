import { describe, expect, it } from 'vitest';
import { profileHeader, profileRank } from '../../../src/ui/screens/profile';
import type { Profile } from '../../../src/config/types';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe } from '../../../src/ui/contracts/leaderboard-wire';
import { t } from '../../../src/i18n';

const p = { id: 'p1', name: 'Malik', country: 'DE', color: 'Orange' } as Profile;
const rankText = (rank: number): string => t('screens.profile.rank', { rank });
const view = (me: LeaderboardMe, status: LeaderboardView['status'] = 'ready'): LeaderboardView => ({ status, reply: { top: [], me, asOf: 1 } });
const listed = (rank: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Malik', country: 'DE', rating: 1500, games: 20, provisional: false, you: true } });

describe('profile header rank (#1334 AC-3)', () => {
  it('shows the rank when given', () => {
    const html = profileHeader(p, 1240, 12);
    expect(html).toContain('pf-rank');
    expect(html).toContain(rankText(12));
    expect(html).toContain('12');
  });
  it('shows no rank without one', () => {
    expect(profileHeader(p, 1240)).not.toContain('pf-rank');
    expect(profileHeader(p, 1240, null)).not.toContain('pf-rank');
  });
});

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
    expect(profileRank(view({ state: 'hidden', rating: 1, games: 1 }), 'p1', 'p1')).toBeNull();
    expect(profileRank(view({ state: 'unrated' }), 'p1', 'p1')).toBeNull();
    expect(profileRank({ status: 'signin', reply: null }, 'p1', 'p1')).toBeNull();
    expect(profileRank(null, 'p1', 'p1')).toBeNull();
  });
});
