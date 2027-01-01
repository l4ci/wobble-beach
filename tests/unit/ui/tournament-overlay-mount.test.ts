import { afterEach, describe, expect, it, vi } from 'vitest';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentOverlay, type TournamentOverlayPorts } from '../../../src/ui/screens/tournament-overlay';
import { fakeDom } from './fake-dom';
import { t } from '../../../src/i18n';
import { COLORS } from '../../../src/data/colors';

vi.mock('../../../src/ui/device', () => ({ menuBtn: { classList: { remove: () => {} } } }));
vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ deviceSelectionChips: () => {} }));
const { rewardSound } = vi.hoisted(() => ({ rewardSound: vi.fn() }));
vi.mock('../../../src/audio/reward-sounds', () => ({ rewardSound }));

/** Only the members `TournamentOverlayPorts` declares. */
function ports() {
  const tour = newTournament('single');
  tour.players = [
    { name: 'Ann', color: 'Orange', device: 'wasd', profileId: null, stats: newPlayerStats() },
    { name: 'Ben', color: 'Blau', device: 'arrows', profileId: null, stats: newPlayerStats() },
  ];
  startRun(tour, seededRng(1));
  const show = vi.fn(), hide = vi.fn(), newGame = vi.fn(), leaveTournament = vi.fn();
  const ctx = {
    hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false, padClaim: { fallback: () => null, state: () => ({ needed: false, sides: [null, null] }), claim: () => () => {} }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show, hide }, actions: { leaveTournament, newGame, requestTilt: vi.fn(), saveSettings: vi.fn() },
    query: { profileById: () => null, tiltDenied: false, features: { skins: true } }, session: { tour },
  } as unknown as TournamentOverlayPorts;
  return { ctx, show, hide, newGame, leaveTournament, tour };
}

afterEach(() => { vi.unstubAllGlobals(); rewardSound.mockClear(); });

/** The fake DOM ignores markup attributes: the question box starts hidden, as its `hidden` attribute says. */
function dom() {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const d = fakeDom(); d.get('t-abort-box').hidden = true; return d;
}

describe('tournament overlay mount', () => {
  it('mounts hidden-able and shows the bracket with an enabled start button', () => {
    const d = dom(), p = ports();
    const screen = mountTournamentOverlay(p.ctx);
    expect(screen.def.primary).toBe('t-go');
    screen.show();
    expect(p.show).toHaveBeenCalledWith('tour');
    expect(d.get('t-bracket').innerHTML).toContain('Ann');
    expect((d.get('t-go') as unknown as { disabled: boolean }).disabled).toBe(false);
  });
  // #2439: a saved bracket with tilt for one of two people opens blocked, as local two-player does, and keeps the choice.
  it('a saved tilt side shows the tilt-local conflict and does not start', () => {
    const d = dom(), p = ports();
    p.tour.players[0].device = 'tilt';
    (p.ctx as unknown as { hasTilt: boolean }).hasTilt = true;
    mountTournamentOverlay(p.ctx).show();
    expect(d.get('t-input-conflict').textContent).toBe(t('screens.input.conflict.tilt-local'));
    expect((d.get('t-go') as unknown as { disabled: boolean }).disabled).toBe(true);
    d.get('t-go').onclick!();
    expect(p.newGame).not.toHaveBeenCalled();
    expect(p.tour.players.map(pl => pl.device)).toEqual(['tilt', 'arrows']);
  });
  it('start leaves the overlay and starts the game', () => {
    const d = dom(), p = ports();
    mountTournamentOverlay(p.ctx).show();
    d.get('t-go').onclick!();
    expect(p.hide).toHaveBeenCalledWith('tour');
    expect(p.newGame).toHaveBeenCalledOnce();
  });
  // #1204 T7 (#1203 choice 6): Abbrechen in a running tournament asks first, in the board footer; the red button waits 5 s.
  it('abort in a running tournament asks first and ends it only after the countdown', () => {
    vi.useFakeTimers();
    try {
      const d = dom(), p = ports();
      mountTournamentOverlay(p.ctx).show();
      d.get('t-abort').onclick!();
      expect(p.leaveTournament).not.toHaveBeenCalled();
      expect(d.get('t-abort-box').hidden).toBe(false);
      expect(d.get('t-go').hidden).toBe(true);
      expect(d.get('t-go').disabled).toBe(true);
      const go = d.get('t-abort-go');
      go.fire('click');
      expect(p.leaveTournament).not.toHaveBeenCalled();
      vi.advanceTimersByTime(5000);
      go.fire('click');
      expect(p.hide).toHaveBeenCalledWith('tour');
      expect(p.leaveTournament).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
  it('the back button of the question returns to the bracket and the tournament goes on', () => {
    vi.useFakeTimers();
    try {
      const d = dom(), p = ports();
      mountTournamentOverlay(p.ctx).show();
      d.get('t-abort').onclick!();
      d.get('t-abort-cancel').fire('click');
      expect(d.get('t-abort-box').hidden).toBe(true);
      expect(d.get('t-abort').hidden).toBe(false);
      expect(d.get('t-go').hidden).toBe(false);
      expect(d.get('t-go').disabled).toBe(false);
      expect(p.leaveTournament).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('a finished tournament leaves at once', () => {
    const d = dom(), p = ports();
    nextMatch(p.tour);
    recordResult(p.tour, { winIdx: 0, score: [15, 9], points: [15, 9], sets: [1, 0], setsMode: 1, stats: { longest: 4, rally: 3, smashes: [1, 0], faults: [0, 1], touches: [9, 8] } });
    expect(p.tour.stage).toBe('done');
    mountTournamentOverlay(p.ctx).show();
    // The way to the main menu has its own name and icon, not those of Cancel (#3253).
    const side = d.get('t-abort') as unknown as { title: string; getAttribute(k: string): string | null };
    expect([side.title, side.getAttribute('data-foot-icon')]).toEqual([t('menu.tour.toMenu'), 'home']);
    d.get('t-abort').onclick!();
    expect(p.leaveTournament).toHaveBeenCalledOnce();
  });
  // #2300 AC-1: the finished board cheers once per won run, not on each repaint; a new run cheers again.
  it('a finished tournament plays the tournament-win sound once per run', () => {
    dom(); const p = ports();
    const screen = mountTournamentOverlay(p.ctx);
    screen.show();
    expect(rewardSound).not.toHaveBeenCalled();
    nextMatch(p.tour);
    recordResult(p.tour, { winIdx: 0, score: [15, 9], points: [15, 9], sets: [1, 0], setsMode: 1, stats: { longest: 4, rally: 3, smashes: [1, 0], faults: [0, 1], touches: [9, 8] } });
    screen.show(); screen.render(); screen.show();
    expect(rewardSound.mock.calls).toEqual([['tournament']]);
    startRun(p.tour, seededRng(2)); screen.render();
    nextMatch(p.tour);
    recordResult(p.tour, { winIdx: 1, score: [9, 15], points: [9, 15], sets: [0, 1], setsMode: 1, stats: { longest: 4, rally: 3, smashes: [0, 1], faults: [1, 0], touches: [8, 9] } });
    screen.render();
    expect(rewardSound.mock.calls).toEqual([['tournament'], ['tournament']]);
  });
});

// #2816: every match leads by a line to the match its winner enters, and an open place names the match that fills it.
describe('tournament bracket lines', () => {
  const NAMES = ['Ann', 'Ben', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hal'];
  /** The bracket markup after `played` matches; the first-named player wins each one. */
  function bracket(format: 'single' | 'double', players: number, played: number, winIdx: 0 | 1 = 0) {
    const d = dom(), p = ports();
    p.tour.format = format;
    p.tour.players = NAMES.slice(0, players).map((name, i) => ({ name, color: (['Orange', 'Blau', 'Rot', 'Gelb'] as const)[i % 4], device: 'wasd', profileId: null, stats: newPlayerStats() }));
    startRun(p.tour, seededRng(1));
    for (let i = 0; i < played && nextMatch(p.tour); i++) recordResult(p.tour, { winIdx, score: winIdx ? [9, 15] : [15, 9], points: [15, 9], sets: [1, 0], setsMode: 1, stats: { longest: 1, rally: 1, smashes: [0, 0], faults: [0, 0], touches: [1, 1] } });
    mountTournamentOverlay(p.ctx).show();
    const html = d.get('t-bracket').innerHTML;
    return { html, sub: d.get('t-sub').textContent, tour: p.tour, links: [...html.matchAll(/<i class="link[^"]*"[^>]*>/g)].map(m => m[0]) };
  }

  it.each([['single', 4, 2], ['single', 8, 6], ['double', 2, 1], ['double', 4, 5], ['double', 8, 13]] as const)('%s with %i players draws a line for each match whose winner plays on', (format, players, lines) => {
    expect(bracket(format, players, 0).links).toHaveLength(lines);
  });
  it('a finished match colours its line in the colour of its winner, an open one does not', () => {
    const { links, tour } = bracket('single', 4, 1);
    const winner = tour.players[tour.lastResult!.winner];
    expect(links.filter(l => l.includes('done'))).toEqual([expect.stringContaining(`--line:${COLORS[winner.color][0]}`)]);
  });
  it('open places name the winner or the loser of the match that fills them', () => {
    const { html } = bracket('double', 4, 0);
    const open = [...html.matchAll(/tbd"><span>([^<]*)</g)].map(m => m[1]);
    const W = (n: number) => t('menu.tour.winnerOf', { n }), L = (n: number) => t('menu.tour.loserOf', { n });
    // Play order: 1 and 2 semi-finals, 3 losers' round 1, 4 final, 5 losers' round 2, 6 grand final.
    expect(open).toEqual([W(1), W(2), W(4), W(5), L(1), L(2), W(3), L(4)]);
  });
  it('the subtitle and the box of the next match show the same number', () => {
    for (const played of [0, 1, 4]) {
      const { html, sub } = bracket('double', 5, played), n = html.match(/<div class="match next[^]*?match-foot"><span>([^<]*)</)![1];
      expect(sub!.endsWith(` · ${n}`)).toBe(true);
    }
  });
  it('the decider after a lost grand final hangs on the grand final', () => {
    const { links, tour } = bracket('double', 4, 6, 1);
    expect(tour.gf).toHaveLength(2);
    expect(links).toHaveLength(6);
  });
});
