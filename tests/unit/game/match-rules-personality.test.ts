import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotPersonalityId } from '../../../src/config/bot-personality';
import { createFxState } from '../../../src/fx/state';
import * as Rules from '../../../src/game/match-rules';
import { newGame } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import { seededRng } from '../../../src/sim/rng';
import type { ReplayRules } from '../../../src/sim/replay';

// #1724 T3, #1815: every bot match start draws a concrete pair; the player never picks one. The functions are read through the
// namespace so a missing export fails as an assertion, not at import.
type Pair = readonly [BotPersonalityId, BotPersonalityId];
type Pick = (pool: readonly BotPersonalityId[]) => BotPersonalityId;
const api = Rules as unknown as {
  drawPersonalities?: (pick: Pick) => Pair;
  startPersonality?: (s: AppState['session'], draw: Pair) => Pair;
};
const ALL: readonly BotPersonalityId[] = ['classic', 'wall', 'smasher', 'lobber', 'trickster', 'sprinter'];
/** A choice an old save or session may still carry (#1724); since #1815 nothing reads it. */
const stale = (s: AppState['session'], choice: string): void => { (s as unknown as Record<string, unknown>).botPersonality = choice; };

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

describe('drawPersonalities', () => {
  it('draws each side from all six personalities, Classic included (#1815)', () => {
    expect(typeof api.drawPersonalities, 'drawPersonalities missing').toBe('function');
    const pools: (readonly BotPersonalityId[])[] = [];
    const pair = api.drawPersonalities!(pool => { pools.push(pool); return pool[0]!; });
    expect(pools).toHaveLength(2);
    for (const pool of pools) expect([...pool].sort()).toEqual([...ALL].sort());
    expect(pair).toEqual([pools[0]![0], pools[1]![0]]);
  });
});

describe('the session', () => {
  it('holds no personality choice (#1815)', () => {
    const { app } = setup('bot');
    expect(app.session).not.toHaveProperty('botPersonality');
  });
});

describe('the pair a match start plays', () => {
  const draw: Pair = ['lobber', 'trickster'];

  it('versus a bot: side 1 always plays the draw, a stale choice is ignored; the player side is Classic', () => {
    expect(typeof api.startPersonality, 'startPersonality missing').toBe('function');
    const { app } = setup('bot');
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'trickster']);
    for (const choice of ['smasher', 'classic', 'random']) {
      stale(app.session, choice);
      expect(api.startPersonality!(app.session, draw), choice).toEqual(['classic', 'trickster']);
    }
  });

  it('bot versus bot: each side its own random personality', () => {
    expect(typeof api.startPersonality, 'startPersonality missing').toBe('function');
    const { app } = setup('bots');
    expect(api.startPersonality!(app.session, draw)).toEqual(draw);
  });

  it('stays Classic in a weekly event, the onboarding background match and every match without a bot', () => {
    expect(typeof api.startPersonality, 'startPersonality missing').toBe('function');
    const { app } = setup('bot');
    app.session.matchVariant = { kind: 'event', event: {} as never, level: 1 };
    expect(api.startPersonality!(app.session, draw)).toEqual(['classic', 'classic']);
    app.session.matchVariant = null;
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
  it('a bot match plays a drawn personality; the config never sees random', () => {
    const { app, deps } = setup('bot');
    app.session.personalityDraws = [['wall', 'sprinter'], ['smasher', 'lobber']];
    expect(newGame(app, deps)).toBe(true);
    expect(app.session.personality).toEqual(['classic', 'sprinter']);
    expect(Rules.matchConfig(app).personality).toEqual(['classic', 'sprinter']);
    // The start used the first draw; the second waits for the next start, and a new one is queued behind it.
    expect(app.session.personalityDraws[0]).toEqual(['smasher', 'lobber']);
    for (const id of app.session.personalityDraws[1]) expect(ALL).toContain(id);
  });

  it('records the same pair in the replay rules; a Classic match records none, as before #1724', () => {
    const starts: ReplayRules[] = [];
    vi.spyOn(ReplayRecorder.prototype, 'start').mockImplementation((_seed, rules) => { starts.push(rules); });
    const replay = { meta: () => ({ id: 'r', createdAt: 0, build: 'test' }), save: () => {} };
    const { app, deps } = setup('bot');
    app.session.personalityDraws = [['wall', 'smasher'], ['sprinter', 'classic']];
    newGame(app, { ...deps, replay });
    newGame(app, { ...deps, replay });
    expect(starts[0]!.personality).toEqual(['classic', 'smasher']);
    expect(starts[1]).not.toHaveProperty('personality');
  });

  it('an online match plays Classic even after a personality match', () => {
    const { app, deps } = setup('bot');
    app.session.personalityDraws = [['wall', 'wall'], ['wall', 'wall']];
    newGame(app, deps);
    expect(app.session.personality).toEqual(['classic', 'wall']);
    app.session.mode = 'online';
    expect(Rules.matchConfig(app).personality).toEqual(['classic', 'classic']);
  });
});
