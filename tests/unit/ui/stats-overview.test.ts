import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountOwnProfile, type OwnProfileFrom, type OwnProfilePorts } from '../../../src/ui/screens/own-profile';
import { newProfileStats } from '../../../src/profile/model';
import type { ProfileStats } from '../../../src/config/types';
import { t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const PLAYED: Partial<ProfileStats> = {
  games: 42, wins: 25, losses: 17, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, faults: 77, longestRally: 17, bestStreak: 6,
  botWins: [9, 6, 3], onlineWins: 5, tournaments: 3, tournamentWins: 1, seconds: 5400, gold: 4321,
};
const NUMBERS = ['wins', 'losses', 'rate', 'games', 'streak', 'time', 'smashes', 'rally', 'online', 'points', 'smashes', 'rally', 'touches', 'botEasy', 'botMedium', 'botHard', 'online', 'tournaments'];

/** Opens "My profile" of a player with `stored`; over the pause list `running` is the preview of the paused match. */
function open(stored: Partial<ProfileStats>, { from = 'menu', running, purist = false }: { from?: OwnProfileFrom; running?: Partial<ProfileStats>; purist?: boolean } = {}) {
  const d = fakeDom({ hidden: true, extend: () => ({ querySelector: () => ({ hidden: true, setAttribute: () => {} }) }) });
  const to = vi.fn(), st = { ...newProfileStats(), ...stored }, preview = vi.fn(() => running ? { ...st, ...running } : null);
  const ctx = {
    router: { show: (id: string) => { d.get(id).hidden = false; } },
    home: { to }, actions: {}, cloud: null,
    query: { features: { achievements: !purist, progression: !purist, skins: !purist } },
    session: { profile: { id: 'p', name: 'Ada', country: 'DE', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: st } },
    statsPreview: { running: preview },
  } as unknown as OwnProfilePorts;
  mountOwnProfile(d.root, ctx, () => {}).open(from);
  const html = (): string => d.get('pf-stats').innerHTML;
  const ids = (): string[] => [...html().matchAll(/data-stat="(\w+)"/g)].map(m => m[1]);
  return { d, to, html, ids, preview };
}

describe('3076 the statistics on My profile', () => {
  it('shows every number in the order of the screen', () => {
    const { ids, html } = open(PLAYED);
    expect(ids()).toEqual(NUMBERS);
    for (const value of ['25', '17', '42', '6', '1 h 30 min', '612 : 540', '96', '1830', '9', '3', '5', '1']) expect(html(), value).toContain(`>${value}<`);
    expect(html()).toContain(t('screens.stats.won', { pct: 60 }));
    expect(html()).toMatch(/class="st-bar[^"]*"[^>]*><i style="width:59\.5\d*%"/);
  });
  it('names the group of the opponents and keeps their tiles free of pictures and icons', () => {
    const { html } = open(PLAYED);
    expect([...html().matchAll(/class="section-head" data-i18n="([^"]+)"/g)].map(m => m[1])).toEqual(['screens.statGroup.play', 'screens.statGroup.wins']);
    expect(html()).not.toMatch(/<canvas|<svg/);
  });
  it('leaves out gold and quadruple faults', () => {
    const { html } = open(PLAYED);
    expect(html()).not.toMatch(/data-stat="(gold|faults)"/);
    expect(html()).not.toMatch(/4321|>77</);
  });
  it('draws no share before the first result, and an unbroken bar while one side is zero', () => {
    expect(open({ seconds: 60 }).html()).toMatch(/class="st-bar none"[^>]*><\/div>/);
    expect(open({ games: 2, wins: 2 }).html()).toMatch(/class="st-bar all"[^>]*><i style="width:100%"/);
    expect(open({ games: 2, losses: 2 }).html()).toMatch(/class="st-bar"[^>]*><\/div>/);
  });
  it('never shows a win rate over 100 %, nor a broken one, when a run brought a win without its match (#3099)', () => {
    for (const [games, wins, pct] of [[0, 1, 0], [1, 2, 100]] as const) {
      const { html } = open({ games, wins, touches: 20 });
      expect(html()).toContain(t('screens.stats.won', { pct }));
      expect(html()).not.toMatch(/NaN|Infinity/);
    }
  });
  it('shows a player without a match no numbers, only the way to the first match (#3258)', () => {
    const { d, to, html, ids } = open({});
    expect(ids()).toEqual([]);
    expect(html()).toContain(t('screens.stats.emptyTitle'));
    expect(html()).toContain('id="st-play"');
    d.get('pf-stats').fire('click', { target: { closest: () => ({ id: 'st-play' }) } });
    expect(to).toHaveBeenCalledWith('m-sub');
    expect(open(PLAYED).html()).not.toContain('st-play');
  });
  it('shows the numbers of a player whose only result is a win or a tournament', () => {
    for (const st of [{ wins: 1 }, { tournaments: 1 }]) expect(open(st).ids()).toEqual(NUMBERS);
  });
  it('keeps every number in Purist mode', () => {
    expect(open(PLAYED, { purist: true }).ids()).toEqual(NUMBERS);
  });
  it('counts the paused match over the pause list only, and offers no way to the Play menu over it', () => {
    const paused = open({}, { from: 'pause', running: { points: 3, pointsAgainst: 1, touches: 9, seconds: 40 } });
    expect(paused.preview).toHaveBeenCalledWith('p');
    expect(paused.html()).toContain('3 : 1');
    const untouched = open({}, { from: 'pause', running: {} });
    expect(untouched.html()).toContain(t('screens.stats.emptyTitle'));
    expect(untouched.html()).not.toContain('id="st-play"');
    const menu = open(PLAYED, { running: { points: 999 } });
    expect(menu.preview).not.toHaveBeenCalled();
    expect(menu.html()).toContain('612 : 540');
    expect(open({ seconds: 60 }, { from: 'pause' }).html(), 'no running match: the stored numbers').toContain('0 : 0');
  });
});
