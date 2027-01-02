import { LocalRecord } from '../../../src/game/local-record';
import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState, type AppState } from '../../../src/game/state';
import { gameOver, giveUp, giveUpLeaves, matchConfig, pauseGame, pointPlayed, resumeGame, showTournament, tickGame, toMainMenu } from '../../../src/game/session';
import { endResume } from '../../../src/game/resume-countdown';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { checksumMatch } from '../../../src/sim/checksum';
import { IDLE } from '../../../src/sim/input-frame';
import { gameOverSim } from '../../../src/sim/rules';
import { seededRng } from '../../../src/sim/rng';
import type { GameMode } from '../../../src/config/rules';
import type { Phase } from '../../../src/sim/types';

function setup(mode: GameMode = 'bot', phase: Phase = 'play') {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode; app.session.match.phase = phase;
  app.session.match.score = [6, 9]; app.session.match.sets = [1, 0]; app.session.match.setScores = [[15, 11]];
  app.session.streaks[app.session.level] = { cur: 4, best: 4 };
  app.session.record = LocalRecord.start(app.session.inputSeen, seededRng(3), 't1');
  const deps = {
    rng: seededRng(1), openMenu: vi.fn(), closeMenu: vi.fn(), burstConfetti: vi.fn(), buzz: vi.fn(), tourRecord: vi.fn(), saveStreak: vi.fn(), recordProfileGame: vi.fn(), recordGiveUp: vi.fn(),
    ticketEnded: vi.fn(), replay: { meta: () => ({ id: 'r', createdAt: 0, build: 'b' }), save: vi.fn() },
  };
  pauseGame(app, deps);
  return { app, deps };
}
const stats = (app: AppState) => app.session.match.stats;
const frame = { left: false, right: false, up: false, down: false } as never;

describe('giveUp: the ticket log (#2410)', () => {
  it.each(['bot', 'tournament', '2p'] as const)('hands the %s log to the upload with the give-up flag', mode => {
    const { app, deps } = setup(mode);
    app.session.record!.ticket!.frames.push([frame, frame], [frame, frame]);
    const seat = mode === 'bot' ? 0 : mode === 'tournament' ? 1 : null;
    giveUp(app, deps, seat);
    expect(deps.ticketEnded).toHaveBeenCalledTimes(1);
    expect(deps.ticketEnded).toHaveBeenCalledWith({ id: 't1', frames: expect.any(Array), checksum: expect.any(Number), giveUp: { seat } });
    expect(deps.ticketEnded.mock.calls[0]![0].frames).toHaveLength(2);
  });
  it('sends the checksum of the state before the pause, which is the state the server re-simulates', () => {
    const { app, deps } = setup('bot', 'serve');
    app.session.match.phase = 'serve';
    const before = checksumMatch(app.session.match) >>> 0;
    app.session.match.phase = 'paused';
    expect(checksumMatch(app.session.match) >>> 0).not.toBe(before);
    giveUp(app, deps, 0);
    expect(deps.ticketEnded.mock.calls[0]![0].checksum).toBe(before);
    expect(app.session.match.phase).toBe('over');
  });
  it('sends nothing for a match without a ticket, and nothing twice', () => {
    const none = setup('bot'); none.app.session.record = null;
    giveUp(none.app, none.deps, 0);
    expect(none.deps.ticketEnded).not.toHaveBeenCalled();
    const twice = setup('bot');
    giveUp(twice.app, twice.deps, 0); giveUp(twice.app, twice.deps, 0);
    expect(twice.deps.ticketEnded).toHaveBeenCalledTimes(1);
  });
});

// #2782: the board of a given-up match needs the same hold time as the board of a played end.
describe('giveUp: the hold time of the board (#2782)', () => {
  /** Ticks until the bracket opens; stops after `max`. */
  function ticksToBracket(app: AppState, max = 1000): number {
    const showTournamentUi = vi.fn();
    const sinks = { onTournamentDue: () => { showTournament(app, { rng: seededRng(1), showTournamentUi }); } } as unknown as EffectSinks;
    let n = 0;
    while (!showTournamentUi.mock.calls.length && n < max) {
      expect(app.session.match.phase).toBe('over');
      tickGame(app, { rng: seededRng(1), controls: () => [IDLE, IDLE], updateDecor: () => {}, sinks });
      n++;
    }
    return n;
  }
  it('a tournament board stays as long as after a played end, then the bracket opens', () => {
    const played = setup('tournament'); resumeGame(played.app, played.deps); endResume(played.app);
    gameOverSim(played.app.session.match, 0, matchConfig(played.app), []);
    const given = setup('tournament');
    given.app.session.match.autoRestart = 0;
    expect(giveUp(given.app, given.deps, 1)).toBe(true);
    const hold = ticksToBracket(given.app);
    expect(hold).toBe(240);
    expect(hold).toBe(ticksToBracket(played.app));
    expect(given.app.session.match.phase).toBe('tourney');
  });
  it('uploads the checksum of the state before the pause: the hold time is no part of it', () => {
    const { app, deps } = setup('tournament');
    const before = checksumMatch({ ...app.session.match, phase: 'play' }) >>> 0;
    giveUp(app, deps, 1);
    expect(deps.ticketEnded.mock.calls[0]![0].checksum).toBe(before);
    expect(checksumMatch({ ...app.session.match, phase: 'play' }) >>> 0, 'the hold time would change it').not.toBe(before);
  });
  it.each(['bot', '2p'] as const)('a %s board still stays until the player leaves it', mode => {
    const { app, deps } = setup(mode);
    giveUp(app, deps, null);
    expect(ticksToBracket(app, 500)).toBe(500);
    expect(app.session.match.phase).toBe('over');
  });
});

// Maintainer decision on #2410: a give-up before the first played point counts nothing; it is the leave of today.
describe('giveUp before the first point (#2410)', () => {
  const at = (mode: GameMode, score: [number, number], sets: [number, number] = [0, 0], setScores: [number, number][] = [], phase: Phase = 'play') => {
    const r = setup(mode, phase);
    r.app.session.match.score = score; r.app.session.match.sets = sets; r.app.session.match.setScores = setScores;
    return r;
  };
  it.each(['bot', '2p'] as const)('refuses a %s give-up at 0:0 in set 1: nothing settles, no board, no upload, the match stays paused', mode => {
    const { app, deps } = at(mode, [0, 0]);
    app.session.record!.ticket!.frames.push([IDLE, IDLE]);
    expect(giveUp(app, deps, mode === 'bot' ? 0 : null)).toBe(false);
    expect(app.session.match.phase).toBe('paused');
    expect(app.session.giveUp).toBeNull();
    expect(deps.recordGiveUp).not.toHaveBeenCalled();
    expect(deps.saveStreak).not.toHaveBeenCalled();
    expect(deps.ticketEnded).not.toHaveBeenCalled();
    expect(deps.closeMenu).not.toHaveBeenCalled();
  });
  it('refuses a tournament give-up at 0:0 and records nothing on the bracket', () => {
    const { app, deps } = at('tournament', [0, 0]);
    expect(giveUp(app, deps, 1)).toBe(false);
    expect(deps.tourRecord).not.toHaveBeenCalled();
  });
  it.each([
    ['one point in set 1', [1, 0], [0, 0], []],
    ['one point for the other side', [0, 1], [0, 0], []],
    ['a finished set and 0:0 in the next', [0, 0], [1, 0], [[15, 11]]],
    ['a set break (the finished set is the score)', [15, 11], [1, 0], [[15, 11]]],
  ] as const)('gives up with %s', (_label, score, sets, setScores) => {
    const { app, deps } = at('bot', [score[0], score[1]], [sets[0], sets[1]], setScores.map(p => [p[0], p[1]] as [number, number]));
    expect(giveUp(app, deps, 0)).toBe(true);
    expect(deps.recordGiveUp).toHaveBeenCalledOnce();
  });
  it('pointPlayed reads the score, the sets and the finished sets', () => {
    expect(pointPlayed({ score: [0, 0], sets: [0, 0], setScores: [] })).toBe(false);
    expect(pointPlayed({ score: [0, 1], sets: [0, 0], setScores: [] })).toBe(true);
    expect(pointPlayed({ score: [0, 0], sets: [0, 1], setScores: [[11, 15]] })).toBe(true);
  });
  it('giveUpLeaves is true for a paused local match without a point, and for nothing else', () => {
    expect(giveUpLeaves(at('bot', [0, 0]).app)).toBe(true);
    expect(giveUpLeaves(at('tournament', [0, 0]).app)).toBe(true);
    expect(giveUpLeaves(at('bot', [1, 0]).app)).toBe(false);
    const spectator = at('bots', [0, 0]); expect(giveUpLeaves(spectator.app)).toBe(false);
    const running = setup('bot'); resumeGame(running.app, running.deps); running.app.session.match.score = [0, 0];
    expect(giveUpLeaves(running.app)).toBe(false);
  });
});

describe('giveUp (#2410)', () => {
  it('a bot give-up ends the match as over, settles once and names the giver', () => {
    const { app, deps } = setup();
    expect(giveUp(app, deps, 0)).toBe(true);
    expect(app.session.match.phase).toBe('over');
    expect(app.session.giveUp).toEqual({ giver: 0 });
    expect(deps.closeMenu).toHaveBeenCalledTimes(1);
    expect(deps.recordGiveUp).toHaveBeenCalledTimes(1);
    expect(deps.recordGiveUp).toHaveBeenCalledWith(0, stats(app));
    expect(deps.recordProfileGame).not.toHaveBeenCalled();
  });
  it('keeps the score at the give-up and the bot streak breaks', () => {
    const { app, deps } = setup();
    giveUp(app, deps, 0);
    expect(app.session.match.score).toEqual([6, 9]);
    expect(app.session.match.setScores).toEqual([[15, 11]]);
    expect(app.session.streaks[app.session.level]!.cur).toBe(0);
    expect(deps.saveStreak).toHaveBeenCalledTimes(1);
  });
  it('plays no win effects and saves no replay', () => {
    const { app, deps } = setup();
    giveUp(app, deps, 0);
    expect(deps.burstConfetti).not.toHaveBeenCalled();
    expect(deps.buzz).not.toHaveBeenCalled();
    expect(app.session.hud.zoomFx).toBeNull();
    expect(deps.replay.save).not.toHaveBeenCalled();
    expect(app.session.record?.ticket).toBeNull();
  });
  it('a second give-up (double click) settles nothing again', () => {
    const { app, deps } = setup();
    expect(giveUp(app, deps, 0)).toBe(true);
    expect(giveUp(app, deps, 0)).toBe(false);
    expect(deps.recordGiveUp).toHaveBeenCalledTimes(1);
  });
  it.each(['countdown', 'serve', 'point', 'setend'] as const)('works from the %s phase (also the pause during a point end)', phase => {
    const { app, deps } = setup('bot', phase);
    expect(giveUp(app, deps, 0)).toBe(true);
    expect(app.session.match.phase).toBe('over');
  });
  it('two players on one device: nobody wins, the giver is null', () => {
    const { app, deps } = setup('2p');
    giveUp(app, deps, null);
    expect(app.session.giveUp).toEqual({ giver: null });
    expect(deps.recordGiveUp).toHaveBeenCalledWith(null, stats(app));
    expect(deps.tourRecord).not.toHaveBeenCalled();
  });
  it('a tournament give-up by seat 1 records winner 0 on the bracket; seat 0 records winner 1', () => {
    const a = setup('tournament');
    giveUp(a.app, a.deps, 1);
    expect(a.deps.tourRecord).toHaveBeenCalledWith(0, stats(a.app), true);
    expect(a.deps.recordGiveUp).toHaveBeenCalledWith(1, stats(a.app));
    const b = setup('tournament');
    giveUp(b.app, b.deps, 0);
    expect(b.deps.tourRecord).toHaveBeenCalledWith(1, stats(b.app), true);
  });
  it('a tournament needs a named giver; a bot match ignores the argument (the human is seat 0)', () => {
    const a = setup('tournament');
    expect(giveUp(a.app, a.deps, null)).toBe(false);
    expect(a.app.session.match.phase).toBe('paused');
    const b = setup('bot');
    giveUp(b.app, b.deps, 1);
    expect(b.app.session.giveUp).toEqual({ giver: 0 });
  });
  it('is refused outside a paused local human match', () => {
    const running = setup(); resumeGame(running.app, running.deps);
    expect(giveUp(running.app, running.deps, 0)).toBe(false);
    for (const mode of ['bots', 'online'] as const) {
      const s = setup(mode);
      s.app.session.match.phase = 'paused'; s.app.session.pausedFrom = 'play';
      expect(giveUp(s.app, s.deps, 0)).toBe(false);
    }
    const attract = setup(); attract.app.session.attract = { prevMode: 'bot' };
    expect(giveUp(attract.app, attract.deps, 0)).toBe(false);
  });
  it('a pause over a finished match gives up nothing', () => {
    const { app, deps } = setup('bot', 'over');
    expect(giveUp(app, deps, 0)).toBe(false);
    expect(deps.recordGiveUp).not.toHaveBeenCalled();
  });
  it('the main menu and a new game clear the give-up', () => {
    const { app, deps } = setup();
    giveUp(app, deps, 0);
    toMainMenu(app, deps);
    expect(app.session.giveUp).toBeNull();
  });
  it('gameOver at the end still plays its effects and settles with two arguments', () => {
    const { app, deps } = setup();
    resumeGame(app, deps);
    gameOver(app, 0, stats(app), deps);
    expect(deps.burstConfetti).toHaveBeenCalled();
    expect(deps.recordProfileGame).toHaveBeenCalledWith(0, stats(app));
    expect(app.session.giveUp).toBeNull();
  });
});
