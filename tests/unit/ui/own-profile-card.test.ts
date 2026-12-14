import { describe, expect, it } from 'vitest';
import type { LeaderboardMe } from '@wobble/shared/protocol';
import type { Profile } from '../../../src/config/types';
import type { BoardView } from '../../../src/ui/contracts/board';
import { ownCardModel, profileCard } from '../../../src/ui/components/profile-card';
import { ownShare } from '../../../src/ui/screens/own-profile';
import { statsTabFor } from '../../../src/ui/screens/stats';
import { entryLink, profileLink } from '../../../src/ui/entry-link';
import { newProfileStats } from '../../../src/profile/model';
import { thresholdFor } from '../../../src/profile/level';
import { setLang } from '../../../src/i18n';

const PROFILE = { id: 'p1', name: 'Robin', country: 'AT', color: 'Lila', ball: 'ball:swirl', skin: { id: 'spiky', parts: ['antlers'] } } as unknown as Profile;
const STATS = { ...newProfileStats(), games: 40, wins: 30, bestStreak: 9, onlineWins: 5, smashes: 77, seconds: 3600, losses: 10 };
const row = { rank: 4, name: 'Robin', country: 'AT', rating: 1612, games: 40, provisional: true, you: true };

describe('2325 T4 ownCardModel', () => {
  it('takes name, country, look and the six tiles from the local profile and its stats, the level from the XP', () => {
    const model = ownCardModel(PROFILE, STATS, thresholdFor(7), null, true);
    expect(model).toEqual({ state: 'own', level: true, profile: {
      name: 'Robin', country: 'AT', level: 7, rank: null, rating: null, provisional: false,
      look: { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' },
      stats: { matches: 40, wins: 30, bestStreak: 9, onlineWins: 5, smashes: 77, seconds: 3600 },
    } });
  });
  it('rank and rating come from the board standing: listed has both, hidden or inactive only the rating, unrated and guest none', () => {
    const of = (me: LeaderboardMe | null) => { const m = ownCardModel(PROFILE, STATS, 0, me, true); return m.state === 'own' ? [m.profile.rank, m.profile.rating, m.profile.provisional] : null; };
    expect(of({ state: 'listed', row })).toEqual([4, 1612, true]);
    expect(of({ state: 'hidden', rating: 1500, games: 12, provisional: false })).toEqual([null, 1500, false]);
    expect(of({ state: 'inactive', rating: 1450, games: 12, provisional: false, hidden: false })).toEqual([null, 1450, false]);
    expect(of({ state: 'unrated' })).toEqual([null, null, false]);
    expect(of({ state: 'guest' })).toEqual([null, null, false]);
  });
  it('a profile before its first online win counts zero online wins', () => {
    const { onlineWins: _, ...stats } = STATS;
    const m = ownCardModel(PROFILE, stats, 0, null, true);
    expect(m.state === 'own' && m.profile.stats.onlineWins).toBe(0);
  });
  it('the card shows the own state with its tiles; Purist leaves out the level pill', () => {
    const html = profileCard(ownCardModel(PROFILE, STATS, 0, { state: 'listed', row }, true));
    expect(html).toContain('data-state="own"');
    expect(html).toContain('pcard-level');
    expect(html).toContain('canvas class="pcard-look"');
    expect([...html.matchAll(/data-stat="([^"]+)"/g)].map(m => m[1])).toEqual(['games', 'winRate', 'streak', 'onlineWins', 'smashes', 'time']);
    const purist = profileCard(ownCardModel(PROFILE, STATS, 0, null, false));
    expect(purist).not.toContain('pcard-level');
    expect(purist).toContain('pcard-rank');
  });
});

describe('2325 T4 ownShare', () => {
  const view = (over: Partial<BoardView> = {}): BoardView => ({ status: 'ready', visibility: 'public', boardProfileId: 'p1', saving: false, countryChangeAt: null, ...over });
  const board = (v: BoardView, id: string | null = 'Pq3xV9sLm2Rt8Kd4Hw6Ny1') => ({ view: () => v, publicIdOf: (pid: string) => (pid === v.boardProfileId ? id : null) });
  it('a guest has no share action', () => {
    expect(ownShare(false, board(view()), 'p1')).toEqual({ state: 'none' });
  });
  it('a public board profile shares its public id', () => {
    expect(ownShare(true, board(view()), 'p1')).toEqual({ state: 'ready', publicId: 'Pq3xV9sLm2Rt8Kd4Hw6Ny1' });
  });
  it('a private board profile shows the private state instead of a dead link', () => {
    expect(ownShare(true, board(view({ visibility: 'private' })), 'p1')).toEqual({ state: 'private' });
  });
  it('2326 a friends-only board profile shares its link (friends can open it) with the friends note', () => {
    expect(ownShare(true, board(view({ visibility: 'friends' })), 'p1')).toEqual({ state: 'friends', publicId: 'Pq3xV9sLm2Rt8Kd4Hw6Ny1' });
    expect(ownShare(true, board(view({ visibility: 'friends' }), null), 'p1')).toEqual({ state: 'none' });
  });
  it('another profile, a board that is not ready, or no known public id offers nothing', () => {
    expect(ownShare(true, board(view()), 'p2')).toEqual({ state: 'none' });
    expect(ownShare(true, board(view({ status: 'loading' })), 'p1')).toEqual({ state: 'none' });
    expect(ownShare(true, board(view(), null), 'p1')).toEqual({ state: 'none' });
    expect(ownShare(true, undefined, 'p1')).toEqual({ state: 'none' });
  });
});

describe('2325 T4 statsTabFor', () => {
  it('the own card shows statistics only; the menu and the pause list show the pane asked for', () => {
    expect(statsTabFor('menu', 'stats')).toBe('stats');   // a direct address shows its own pane
    expect(statsTabFor('card', 'ach')).toBe('stats');
    expect(statsTabFor('pause', 'stats')).toBe('stats');
    expect(statsTabFor('pause', 'ach')).toBe('ach');
  });
});

describe('2325 T4 profileLink', () => {
  it('a language entry links in the current language, a custom mount keeps its path', () => {
    setLang('de');
    const loc = { origin: 'https://wobble-beach.gg', pathname: '/en/' };
    expect(profileLink(loc, 'Pq3xV9sLm2Rt8Kd4Hw6Ny1')).toBe('https://wobble-beach.gg/de/#/p/Pq3xV9sLm2Rt8Kd4Hw6Ny1');
    expect(entryLink({ ...loc, pathname: '/' })).toBe('https://wobble-beach.gg/de/');
    expect(entryLink({ ...loc, pathname: '/dist/index.html' })).toBe('https://wobble-beach.gg/dist/index.html');
    setLang('en');
  });
});
