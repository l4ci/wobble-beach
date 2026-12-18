import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState, type AppState } from '../../../src/game/state';
import { gameOver, giveUp, pauseGame, resumeGame, toMainMenu } from '../../../src/game/session';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import type { GameMode } from '../../../src/config/rules';
import type { Phase } from '../../../src/sim/types';

function setup(mode: GameMode = 'bot', phase: Phase = 'play') {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode; app.session.match.phase = phase;
  app.session.match.score = [6, 9]; app.session.match.sets = [1, 0]; app.session.match.setScores = [[15, 11]];
  app.session.streaks[app.session.level] = { cur: 4, best: 4 };
  app.session.ticketLog = { id: 't1', frames: [] };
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
    app.session.ticketLog!.frames.push([frame, frame], [frame, frame]);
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
    const none = setup('bot'); none.app.session.ticketLog = null;
    giveUp(none.app, none.deps, 0);
    expect(none.deps.ticketEnded).not.toHaveBeenCalled();
    const twice = setup('bot');
    giveUp(twice.app, twice.deps, 0); giveUp(twice.app, twice.deps, 0);
    expect(twice.deps.ticketEnded).toHaveBeenCalledTimes(1);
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
    expect(app.session.ticketLog).toBeNull();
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
    expect(a.deps.tourRecord).toHaveBeenCalledWith(0, stats(a.app));
    expect(a.deps.recordGiveUp).toHaveBeenCalledWith(1, stats(a.app));
    const b = setup('tournament');
    giveUp(b.app, b.deps, 0);
    expect(b.deps.tourRecord).toHaveBeenCalledWith(1, stats(b.app));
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
