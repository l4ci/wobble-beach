import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountStats, type StatsFrom, type StatsPorts } from '../../../src/ui/screens/stats';
import { newProfileStats } from '../../../src/profile/model';
import type { ProfileStats } from '../../../src/config/types';
import { t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

const PLAYED: Partial<ProfileStats> = {
  games: 42, wins: 25, losses: 17, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, faults: 77, longestRally: 17, bestStreak: 6,
  botWins: [9, 6, 3], onlineWins: 5, tournaments: 3, tournamentWins: 1, seconds: 5400, gold: 4321,
};

/** Opens the statistics of a profile with `stored`; over the pause list `running` is the preview of the paused match. */
function open(stored: Partial<ProfileStats>, from: StatsFrom = 'card', running?: Partial<ProfileStats>) {
  const d = fakeDom({ hidden: true, extend: () => ({ add() {} }) });
  vi.stubGlobal('Option', class {});
  const to = vi.fn(), st = { ...newProfileStats(), ...stored };
  const ctx = {
    router: { show: (id: string) => { d.get(id).hidden = false; } },
    home: { title() {}, to },
    query: { features: { achievements: true, progression: true, skins: true } },
    session: { profile: { id: 'p', inventory: [], color: 'Orange', skin: { id: 'bumps', parts: [] } }, stats: { p: st } },
    statsPreview: { running: () => running ? { ...st, ...running } : null },
  } as unknown as StatsPorts;
  const screen = mountStats(d.root, ctx, () => {});
  screen.show(from, 'stats');
  const html = (): string => d.get('pf-stats').innerHTML;
  return { d, to, screen, html, value: (stat: string): string | undefined => new RegExp(`data-stat="${stat}"[^]*?<b[^>]*>([^<]*)<`).exec(html())?.[1] };
}

describe('2881 statistics as a beach picture', () => {
  it('leads with the wins, their share against the losses and the wobble', () => {
    const { html, value } = open(PLAYED);
    expect(value('wins')).toBe('25');
    expect(html()).toMatch(/class="st-bar[^"]*"[^>]*><i style="width:59\.5\d*%"/);
    expect(html()).toContain(t('screens.stats.won', { pct: 60 }));
    expect(html()).toContain(t('screens.stats.lost', { n: 17 }));
    expect(html().match(/class="beach-figure"/g)).toHaveLength(1);
  });
  it('shows matches, best streak and time as chips, then the play tiles and the wins by opponent with the online wins', () => {
    const { html, value } = open(PLAYED);
    const ids = (cls: string): string[] => [...html().matchAll(new RegExp(`class="${cls}" data-stat="(\\w+)"`, 'g'))].map(m => m[1]);
    expect(ids('st-chip')).toEqual(['games', 'streak', 'time']);
    expect(ids('stat')).toEqual(['points', 'smashes', 'rally', 'touches']);
    expect(ids('st-win')).toEqual(['botEasy', 'botMedium', 'botHard', 'online', 'tournaments']);
    expect(['games', 'streak', 'time', 'points', 'smashes', 'rally', 'touches'].map(value)).toEqual(['42', '6', '1 h 30 min', '612 : 540', '96', '17', '1830']);
    expect(['botEasy', 'botMedium', 'botHard', 'online', 'tournaments'].map(value)).toEqual(['9', '6', '3', '5', '1']);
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
      const html = open({ games, wins, touches: 20 }).html();   // a won match always has touches
      expect(html).toContain(t('screens.stats.won', { pct }));
      expect(html).not.toMatch(/NaN|Infinity/);
    }
  });
  it('invites a new player to the first match instead of zeros', () => {
    const { d, to, html } = open({});
    expect(html()).toContain(t('screens.stats.emptyTitle'));
    expect(html()).toContain('id="st-play"');
    expect(html()).not.toContain('data-stat=');
    d.get('pf-stats').fire('click', { target: { closest: () => ({ id: 'st-play' }) } });
    expect(to).toHaveBeenCalledWith('m-sub');
  });
  it('adds the paused first match, and offers no way to the Play menu over it', () => {
    const paused = open({}, 'pause', { points: 3, pointsAgainst: 1, touches: 9, seconds: 40 });
    expect(paused.value('points')).toBe('3 : 1');
    expect(paused.value('wins')).toBe('0');
    const untouched = open({}, 'pause', {});
    expect(untouched.html()).toContain(t('screens.stats.emptyTitle'));
    expect(untouched.html()).not.toContain('id="st-play"');
  });
});
