import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotPersonalityId } from '../../../src/config/bot-personality';
import { createFxState } from '../../../src/fx/state';
import * as Rules from '../../../src/game/match-rules';
import { newGame } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import { seededRng } from '../../../src/sim/rng';
import type { ReplayRules } from '../../../src/sim/replay';

// #1724 T3: the setup's choice (Random or a concrete personality) becomes a concrete pair once per match start. The functions
// are read through the namespace so a missing export fails as an assertion, not at import.
type Pair = readonly [BotPersonalityId, BotPersonalityId];
type Pick = (pool: readonly BotPersonalityId[]) => BotPersonalityId;
const api = Rules as unknown as {
  resolvePersonality?: (choice: BotPersonalityId | 'random', pick: Pick) => BotPersonalityId;
  startPersonality?: (s: AppState['session'], draw: Pair) => Pair;
};
const NAMED: readonly BotPersonalityId[] = ['wall', 'smasher', 'lobber', 'trickster', 'sprinter'];

function setup(mode: 'bot' | 'bots' | '2p' = 'bot') {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  app.session.mode = mode;
  let next = 0;
  // Cycles through the pool: every draw is visible and none repeats until the pool is used up.
  const pickPersonality: Pick = pool => pool[next++ % pool.length]!;
  const deps = { rng, profileOf: () => null, openMenu: () => {}, closeMenu: () => {}, flashControlHint: () => {}, showTournamentUi: () => {}, pickPersonality };
  return { app, deps };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('resolvePersonality', () => {
  it('keeps a concrete choice and draws nothing', () => {
    expect(typeof api.resolvePersonality, 'resolvePersonality missing').toBe('function');
    const pick = vi.fn<Pick>(() => 'wall');
    for (const id of ['classic', ...NAMED] as const) expect(api.resolvePersonality!(id, pick)).toBe(id);
    expect(pick).not.toHaveBeenCalled();
  });

  it('resolves Random by the injected pick among the five named personalities, never Classic and never random', () => {
    expect(typeof api.resolvePersonality, 'resolvePersonality missing').toBe('function');
    const pools: (readonly BotPersonalityId[])[] = [];
    for (let i = 0; i < NAMED.length; i++) {
      const got = api.resolvePersonality!('random', pool => { pools.push(pool); return pool[i]!; });
      expect(got).toBe(NAMED[i]);
    }
    for (const pool of pools) expect([...pool]).toEqual(NAMED);
  });
});

describe('the pair a match start plays', () => {
  const draw: Pair = ['lobber', 'trickster'];

  it('versus a bot: side 1 plays the choice, Random takes the draw; the player side is Classic', () => {
    expect(typeof api.startPersonality, 'startPersonality missing').toBe('function');
    const { app } = setup('bot');
    app.session.botPersonality = 'random';
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'trickster']);
    app.session.botPersonality = 'smasher';
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'smasher']);
    app.session.botPersonality = 'classic';
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'classic']);
  });

  it('bot versus bot: each side its own random personality, whatever the choice', () => {
    expect(typeof api.startPersonality, 'startPersonality missing').toBe('function');
    const { app } = setup('bots');
    app.session.botPersonality = 'wall';
    expect(api.startPersonality!(app.session, draw)).toEqual(draw);
  });

  it('stays Classic in a weekly event, the onboarding background match and every match without a bot', () => {
    expect(typeof api.startPersonality, 'startPersonality missing').toBe('function');
    const { app } = setup('bot');
    app.session.botPersonality = 'smasher';
    app.session.weeklyEvent = {} as never;
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'classic']);
    app.session.weeklyEvent = null;
    app.session.attract = { prevMode: 'bot' };
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'classic']);
    app.session.attract = null;
    for (const mode of ['2p', 'tournament', 'online'] as const) {
      app.session.mode = mode;
      expect(api.startPersonality!(app.session, draw), mode).toEqual(['classic', 'classic']);
    }
  });
});

describe('newGame: one concrete pair for config and replay', () => {
  it('a Random bot match plays a drawn named personality; the config never sees random', () => {
    const { app, deps } = setup('bot');
    app.session.botPersonality = 'random';
    app.session.personalityDraws = [['wall', 'sprinter'], ['smasher', 'lobber']];
    expect(newGame(app, deps)).toBe(true);
    expect(app.session.personality).toEqual(['classic', 'sprinter']);
    expect(Rules.matchConfig(app).personality).toEqual(['classic', 'sprinter']);
    // The start used the first draw; the second waits for the next start, and a new one is queued behind it.
    expect(app.session.personalityDraws[0]).toEqual(['smasher', 'lobber']);
    for (const id of app.session.personalityDraws[1]) expect(NAMED).toContain(id);
  });

  it('records the same pair in the replay rules; a Classic match records none, as before #1724', () => {
    const starts: ReplayRules[] = [];
    vi.spyOn(ReplayRecorder.prototype, 'start').mockImplementation((_seed, rules) => { starts.push(rules); });
    const replay = { meta: () => ({ id: 'r', createdAt: 0, build: 'test' }), save: () => {} };
    const { app, deps } = setup('bot');
    app.session.botPersonality = 'smasher';
    newGame(app, { ...deps, replay });
    app.session.botPersonality = 'classic';
    newGame(app, { ...deps, replay });
    expect(starts[0]!.personality).toEqual(['classic', 'smasher']);
    expect(starts[1]).not.toHaveProperty('personality');
  });

  it('an online match plays Classic even after a personality match', () => {
    const { app, deps } = setup('bot');
    app.session.botPersonality = 'wall';
    newGame(app, deps);
    app.session.mode = 'online';
    expect(Rules.matchConfig(app).personality).toEqual(['classic', 'classic']);
  });
});
