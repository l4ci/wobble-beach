import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { ruleInputs } from '../../../src/game/match-rules';
import { CUSTOM_DEFAULT, customOn } from '../../../src/config/rules';
import { gameOver, onMatchRestarted, pauseGame, startAttract, startOrRestart, stopAttract, toMainMenu } from '../../../src/game/session';
import { matchLiveness } from '../../../src/game/match-liveness';
import { collectSettings } from '../../../src/game/settings-store';
import { matchStatusView } from '../../../src/app/match-status';
import { seededRng } from '../../../src/sim/rng';
import type { Profile } from '../../../src/config/types';

/** No profile, saved mode 'bot': the onboarding start view of a new player. */
function fixture() {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = 'bot';
  const cosmetic = seededRng(279);
  let serial = 0;
  const generateBot = vi.fn(() => ({ name: `Bot ${++serial}`, skin: { id: 'plain', parts: [`cap:${Math.floor(cosmetic.next() * 1000)}`] } }));
  const save = vi.fn();
  const deps = {
    rng: seededRng(9), profileOf: () => null as Profile | null, generateBot,
    replay: { meta: () => ({ id: 'r', createdAt: 0, build: 'test' }), save },
    openMenu: vi.fn(), closeMenu: vi.fn(), showTournamentUi: vi.fn(), recordBotWatchTime: vi.fn(),
    burstConfetti: vi.fn(), buzz: vi.fn(), tourRecord: vi.fn(), recordProfileGame: vi.fn(), saveStreak: vi.fn(),
  };
  return { app, deps, generateBot, save };
}

describe('attract match behind onboarding', () => {
  it('starts a bots match with two fresh bots and no replay recorder', () => {
    const { app, deps, generateBot } = fixture();
    startAttract(app, deps);
    const s = app.session;
    expect(s.mode).toBe('bots');
    expect(s.attract).toEqual({ prevMode: 'bot' });
    expect(s.match.phase).toBe('countdown');
    expect(s.record!.snapshot(s.match, 'play')).toBeNull();
    expect(generateBot).toHaveBeenCalledTimes(2);
    expect(s.botIdentities.every(b => b !== null)).toBe(true);
  });

  it('2800 plays in the time of day of the menus, whatever a match would draw', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { app, deps } = fixture();
      startAttract(app, { ...deps, rng: seededRng(seed) });
      expect(app.session.daytime, `seed ${seed}`).toBe('noon');
      expect(app.session.setDaytimes).toEqual(['noon']);
    }
  });

  it('plays by the standard rules even when the saved settings have Custom on', () => {
    const { app, deps } = fixture();
    app.session.custom = { ...CUSTOM_DEFAULT, on: true, points: 3, gravity: 0.7 };
    startAttract(app, deps);
    expect(customOn(ruleInputs(app.session))).toBe(false);
    expect(app.session.custom.on).toBe(true);
  });

  it('restarts with new bots and still records nothing', () => {
    const { app, deps, generateBot } = fixture();
    startAttract(app, deps);
    const first = structuredClone(app.session.botIdentities);
    onMatchRestarted(app, deps);
    expect(generateBot).toHaveBeenCalledTimes(4);
    expect(app.session.botIdentities).not.toEqual(first);
    expect(app.session.record?.snapshot(app.session.match, 'play') ?? null).toBeNull();
  });

  it('records no profile game and saves no replay at match end', () => {
    const { app, deps, save } = fixture();
    startAttract(app, deps);
    gameOver(app, 0, app.session.match.stats, deps);
    expect(deps.recordProfileGame).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('is scenery, not a match: no liveness, no status, no pause, no restart key', () => {
    const { app, deps } = fixture();
    startAttract(app, deps);
    expect(matchLiveness(app.session)).toMatchObject({ present: false, live: false, paused: false, ended: false });
    expect(matchStatusView(app).active).toBe(false);
    pauseGame(app, deps);
    expect(deps.openMenu).not.toHaveBeenCalled();
    expect(app.session.match.phase).toBe('countdown');
    app.session.match.phase = 'over';
    const identity = app.session.matchIdentity;
    startOrRestart(app, deps);
    expect(app.session.matchIdentity).toBe(identity);
  });

  it('never saves the bots mode as the player setting', () => {
    const { app, deps } = fixture();
    startAttract(app, deps);
    expect(collectSettings(app, { muted: false, volume: 1, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 }).mode).toBe('bot');
  });

  it('stops back to the idle home scene with the saved mode', () => {
    const { app, deps } = fixture();
    startAttract(app, deps);
    stopAttract(app, deps.rng);
    const s = app.session;
    expect(s.attract).toBeNull();
    expect(s.mode).toBe('bot');
    expect(s.match.phase).toBe('menu');
    expect(s.botIdentities).toEqual([null, null]);
    expect(s.match.score).toEqual([0, 0]);
  });

  it('leaves to the main menu without spectator time and with the saved mode', () => {
    const { app, deps } = fixture();
    startAttract(app, deps);
    toMainMenu(app, deps);
    expect(deps.recordBotWatchTime).not.toHaveBeenCalled();
    expect(app.session.attract).toBeNull();
    expect(app.session.mode).toBe('bot');
  });
});
