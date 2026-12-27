import { describe, expect, it } from 'vitest';
import type { LeaderboardMe, LeaderboardReply, PublicProfile } from '@wobble/shared/protocol';
import { profileCard } from '../../../src/ui/components/profile-card';
import { leaderboardBar, leaderboardBody, leaderboardModeTabs, viewOfMode } from '../../../src/ui/screens/leaderboard';
import { t } from '../../../src/i18n';

/** Ranked Classic and Turbo (#2926) on the screens: named once a player has a Turbo rating, and exactly the old markup before. */
const row = (rank: number) => ({ rank, name: 'Ada', country: 'DE', rating: 1031, games: 4, provisional: true, you: true });
const listed: LeaderboardMe = { state: 'listed', row: row(5) };
const bar = (me: LeaderboardMe, mode?: 'classic' | 'turbo'): string => leaderboardBar({ me, activeDays: 30, ...(mode ? { mode } : {}) }, 'on');
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('2926 leaderboard bar and empty board', () => {
  it('names the mode of the board', () => {
    expect(words(bar(listed, 'turbo'))).toContain('Turbo');
    expect(words(bar(listed, 'classic'))).toContain('Classic');
    expect(words(bar({ state: 'unrated' }, 'turbo'))).toContain('Turbo');
    expect(words(bar({ state: 'inactive', rating: 1000, games: 3, provisional: true, hidden: false }, 'turbo'))).toMatch(/Turbo.*30|30.*Turbo/);
  });
  it('keeps the old words without a mode', () => {
    expect(words(bar(listed))).toContain(t('screens.leaderboard.rank'));
    expect(words(bar({ state: 'unrated' }))).toContain(t('screens.leaderboard.meUnrated'));
  });
  it('offers no Ranked search from the Turbo board: that button starts a Classic search', () => {
    expect(bar({ state: 'unrated' }, 'turbo')).not.toContain('lb-play');
    expect(bar({ state: 'unrated' }, 'classic')).toContain('lb-play');
  });
  it('an empty board says which mode nobody has a rank in', () => {
    const reply: LeaderboardReply = { top: [], me: { state: 'unrated' }, asOf: 1, activeDays: 30, regional: [], mode: 'turbo', modes: { classic: listed, turbo: { state: 'unrated' } } };
    expect(words(leaderboardBody({ status: 'ready', reply }, 'global'))).toContain('Turbo');
  });
});

describe('2926 the mode switch', () => {
  const one: LeaderboardReply = { top: [], me: listed, asOf: 1, activeDays: 30, regional: [] };
  const two: LeaderboardReply = { ...one, mode: 'classic', modes: { classic: listed, turbo: { state: 'unrated' } } };
  it('is there only for a reply with both modes', () => {
    expect([leaderboardModeTabs(null), leaderboardModeTabs(one)]).toEqual([[], []]);
    expect(leaderboardModeTabs(two).map(tab => [tab.id, tab.label])).toEqual([['classic', 'Classic'], ['turbo', 'Turbo']]);
  });
  it('never shows the board of the other mode: it waits, or says that the read failed', () => {
    expect(viewOfMode({ status: 'ready', reply: two }, 'turbo')).toEqual({ status: 'loading', reply: null });
    expect(viewOfMode({ status: 'error', reply: two }, 'turbo')).toEqual({ status: 'error', reply: null });
    expect(viewOfMode({ status: 'ready', reply: two }, 'classic').reply).toBe(two);
  });
  it('shows the one board of a server without the modes, whatever was played last', () => {
    expect(viewOfMode({ status: 'ready', reply: one }, 'turbo').reply).toBe(one);
  });
});

describe('2926 public profile', () => {
  const profile: PublicProfile = {
    name: 'Ada', country: 'DE', level: 4, rating: 1650, provisional: false, rank: 3, look: null,
    stats: { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 },
  };
  const card = (p: Partial<PublicProfile>): string => profileCard({ state: 'public', profile: { ...profile, ...p } });
  const boxes = (html: string): string[] => [...html.matchAll(/<li class="pcard-mode"[^>]*>(.*?)<\/li>/gs)].map(m => words(m[1]!));

  it('shows one box per rated mode with rank and rating, Classic first', () => {
    const both = boxes(card({ turbo: { rating: 1031, provisional: true, rank: 5 } }));
    expect(both).toHaveLength(2);
    expect(both[0]).toMatch(/Classic.*3.*1650/);
    expect(both[1]).toMatch(/Turbo.*5.*1031/);
    expect(both[1]).toContain(t('screens.publicProfile.provisional'));
    expect(both[0]).not.toContain(t('screens.publicProfile.provisional'));
  });
  it('a player with Turbo alone has the Turbo box alone, without the general rank', () => {
    const html = card({ rating: null, rank: null, turbo: { rating: 1031, provisional: false, rank: null } });
    expect(boxes(html)).toHaveLength(1);
    expect(boxes(html)[0]).toContain(t('screens.publicProfile.unranked'));
    expect(html).not.toContain('pcard-rank');
    expect(html).not.toContain('pcard-rating"');
  });
  it('is the card of today without a Turbo match, whether the server has Turbo on or off', () => {
    const off = card({});
    expect(card({ turbo: { rating: null, provisional: true, rank: null } })).toBe(off);
    expect(off).toContain('pcard-rank');
    expect(boxes(off)).toEqual([]);
  });
});
