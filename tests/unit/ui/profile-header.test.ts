import { describe, expect, it } from 'vitest';
import { playerTitle, profileHeader, profileRank } from '../../../src/ui/screens/profile';
import type { Profile } from '../../../src/config/types';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import type { LeaderboardMe } from '@wobble/shared/protocol';
import { t } from '../../../src/i18n';

const p = { id: 'p1', name: 'Malik <b>', country: 'DE', color: 'Orange' } as Profile;
const rankText = (rank: number): string => t('screens.profile.rank', { rank });
const view = (me: LeaderboardMe, status: LeaderboardView['status'] = 'ready'): LeaderboardView => ({ status, reply: { top: [], me, asOf: 1, activeDays: 30, regional: [] } });
const listed = (rank: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Malik', country: 'DE', rating: 1500, games: 20, provisional: false, you: true } });

describe('profileHeader (#73 AC-2)', () => {
  it('1240 XP: ring, name, bar 49 %, remaining text', () => {
    const html = profileHeader(p, 1240);
    expect(html).toContain('noch <b>360 XP</b> bis Level 5');
    expect(html).toContain('width:48.6%');
    expect(html).toContain('lvring lg');
    expect(html).toContain('Malik &lt;b&gt;');
  });
});

describe('profileHeader next milestone (#943)', () => {
  it('names the next milestone level and its item below the XP line', () => {
    const html = profileHeader(p, 1240);   // level 4
    expect(html).toContain('class="xpline milestone"'); expect(html).toContain('Level 5');
  });
  it('past level 35 it names the gold of the next level ending in 5', () => {
    expect(profileHeader(p, 100 * 34 ** 2)).toContain('Level 45');   // level 35
  });
});

it.each([[5, 15], [15, 25], [25, 35]] as const)('level %i profile names reward level %i', (level, next) => {
  expect(profileHeader(p, 100 * (level - 1) ** 2)).toContain(`Level ${next}`);
});

describe('player overlay title (#520)', () => {
  it('leaves the title to the pill header and names the overlay "Spieler" in purist mode', () => {
    expect(playerTitle(true)).toBe('');
    const title = playerTitle(false);
    expect(title, `expected title 'Spieler', got '${title}'`).toBe('Spieler');
  });
});

describe('profile header rank (#1334 AC-3)', () => {
  it('shows the rank when given', () => {
    const html = profileHeader(p, 1240, 12);
    expect(html).toContain('pf-rank');
    expect(html).toContain(rankText(12));
    expect(html).toContain('12');
  });
  it('renders the rank as a button that opens the leaderboard (#1388)', () => {
    expect(profileHeader(p, 1240, 12)).toMatch(/<button type="button" id="pf-rank" class="pf-rank"[^>]*>[^<]*12[^<]*<\/button>/);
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
    expect(profileRank(view({ state: 'hidden', rating: 1, games: 1, provisional: true }), 'p1', 'p1')).toBeNull();
    expect(profileRank(view({ state: 'unrated' }), 'p1', 'p1')).toBeNull();
    expect(profileRank({ status: 'loading', reply: null }, 'p1', 'p1')).toBeNull();
    expect(profileRank(view({ state: 'guest' }), 'p1', 'p1')).toBeNull();
    expect(profileRank(null, 'p1', 'p1')).toBeNull();
  });
});

describe('profile header of an inactive player (#1699 AC-11)', () => {
  const idle: LeaderboardMe = { state: 'inactive', rating: 1500, games: 20, provisional: false, hidden: false };
  it('is the inactive standing with the day count, for the board profile only', () => {
    expect(profileRank(view(idle), 'p1', 'p1')).toEqual({ idleDays: 30 });
    expect(profileRank(view(idle), 'p2', 'p1')).toBeNull();
  });
  it('shows a short "no rank" label that fits the narrow column; the reason and how to return are its title and the board\'s own line', () => {
    const html = profileHeader(p, 1240, { idleDays: 30 });
    expect(html).toMatch(/<button type="button" id="pf-rank" class="pf-rank"[^>]*>/);
    const label = html.match(/<button[^>]*id="pf-rank"[^>]*>([^<]*)<\/button>/)?.[1];
    expect(label).toBe(t('screens.profile.rankInactive'));
    expect(label!.length).toBeLessThanOrEqual(24);
    expect(html).toContain(`title="${t('screens.leaderboard.meInactive', { days: 30 })}"`);
  });
});
