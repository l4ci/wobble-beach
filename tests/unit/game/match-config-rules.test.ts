import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_PAIR } from '../../../src/config/bot-personality';
import { DIFF } from '../../../src/config/difficulty';
import * as R from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { isBot, matchConfig, matchReplayRules, nameOf, personalityField, ruleInputs } from '../../../src/game/match-rules';
import { careerMatch, selectCareer } from '../../../src/game/career';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import { newGame } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { effectiveBotLevel, selectWeeklyEvent } from '../../../src/game/weekly-event';
import { careerRuleInputs } from '../../../src/profile/career';
import { newPlayerStats } from '../../../src/tournament/model';
import { nextMatch, startRun } from '../../../src/tournament/run';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { configFromRules, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { MatchConfig } from '../../../src/sim/types';

// #2226: the live MatchConfig is built from the match's replay rules, the same way a replay builds it. Every ruleInputs branch
// (bot, bots, 2p, tournament, career, weekly event, online) is pinned against the builders from before #2226.

type Key = Exclude<keyof R.CustomRules, 'on'>;
const KEYS = Object.keys(R.CUSTOM_CHOICES) as Key[];
/** Custom off, then every field at every allowed value with Custom on, then every field at its first non-default value at once. */
const COMBOS: [string, R.CustomRules][] = [
  ['standard', { ...R.CUSTOM_DEFAULT }],
  ...KEYS.flatMap(k => (R.CUSTOM_CHOICES[k] as readonly (number | boolean)[]).map(v => [`${k}=${String(v)}`, { ...R.CUSTOM_DEFAULT, on: true, [k]: v }] as [string, R.CustomRules])),
  ['all changed', { ...R.CUSTOM_DEFAULT, on: true, ...Object.fromEntries(KEYS.map(k => [k, (R.CUSTOM_CHOICES[k] as readonly (number | boolean)[]).find(v => v !== R.CUSTOM_DEFAULT[k])])) }],
];

/** The field-by-field builder live play used before #2226: the oracle that the derived config changes nothing. */
function fieldByField(app: AppState): MatchConfig {
  const s = app.session, r = ruleInputs(s);
  return { mode: s.mode, level: s.mode === 'online' ? R.ONLINE_LEVEL : effectiveBotLevel(s), setBreakTicks: R.setBreakTicks(r), targetScore: R.effTarget(r), sets: R.effSets(r), deuce: R.effDeuce(r), gravityK: R.gravK(r),
    ballR: s.ballR, maxTouches: s.maxTouches,
    netTop: R.netTop(r), bounceK: R.bounceK(r), blobK: R.blobK(r), timeLimit: R.timeLimitTicks(r), catchUp: R.catchUpOn(r), speedUp: R.speedUpOn(r), jumpK: R.jumpK(r),
    isBot: [isBot(app, 0), isBot(app, 1)], difficulty: DIFF, names: [nameOf(app, 0), nameOf(app, 1)],
    personality: s.mode === 'bot' || s.mode === 'bots' ? s.personality : CLASSIC_PAIR };
}

/** The replay rules `newGame` recorded before #2226, from the session cache `applyCustomRules` filled. */
function oldRecorderRules(app: AppState): ReplayRules {
  const s = app.session, inputs = ruleInputs(s);
  return { ...inputs, custom: { ...inputs.custom }, level: effectiveBotLevel(s), ballR: s.ballR, maxTouches: s.maxTouches, ...personalityField(s.personality) };
}
/** The rules `onlineMatchLog` wrote before #2226. */
function oldOnlineLogRules(app: AppState): ReplayRules {
  const s = app.session, o = s.online;
  return { ...o.rules, custom: { ...o.rules.custom }, level: R.ONLINE_LEVEL, ballR: s.ballR, maxTouches: s.maxTouches };
}

function setup(mode: 'bot' | 'bots' | '2p' | 'tournament') {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  app.session.mode = mode; app.session.devs = ['wasd', 'arrows'];   // two keyboards: a 2p start has no input conflict
  app.session.personalityDraws = [['wall', 'smasher'], ['lobber', 'sprinter']];
  const deps = { rng, profileOf: () => null, openMenu: () => {}, closeMenu: () => {}, flashControlHint: () => {}, showTournamentUi: () => {}, pickPersonality: () => 'trickster' as const,
    generateBot: () => ({ name: 'Random Bot', skin: { id: 'bumps', parts: [] } }),
    replay: { meta: () => ({ id: 'r', createdAt: 0, build: 'test' }), save: () => {} } };
  return { app, deps };
}

/** Starts the match through `newGame` and checks the live config against the recorded rules and the old builders. */
function startAndCheck(app: AppState, deps: ReturnType<typeof setup>['deps'], name: string): void {
  const starts: ReplayRules[] = [];
  vi.spyOn(ReplayRecorder.prototype, 'start').mockImplementation((_seed, rules) => { starts.push(rules); });
  expect(newGame(app, deps), name).toBe(true);
  vi.restoreAllMocks();
  expect(starts, name).toHaveLength(1);
  const names: [string, string] = [nameOf(app, 0), nameOf(app, 1)];
  expect(matchConfig(app), name).toEqual(configFromRules(starts[0]!, names));
  expect(matchConfig(app), name).toEqual(fieldByField(app));
  expect(JSON.stringify(starts[0]), name).toBe(JSON.stringify(oldRecorderRules(app)));
}

afterEach(() => { vi.restoreAllMocks(); });

describe('the live match config (#2226 AC-1)', () => {
  it.each(['bot', 'bots', '2p'] as const)('%s: equals the config built from the recorded replay rules for every custom-rule combination', mode => {
    for (const [name, custom] of COMBOS) {
      const { app, deps } = setup(mode);
      app.session.custom = { ...custom };
      startAndCheck(app, deps, name);
    }
  });

  it('tournament: plays the run copy of every custom-rule combination through the real start', () => {
    for (const [name, custom] of COMBOS) {
      const { app, deps } = setup('tournament'), s = app.session;
      s.tour.players = ['A', 'B'].map((n, i) => ({ name: n, color: i ? 'Blau' as const : 'Orange' as const, device: i ? 'arrows' as const : 'wasd' as const, profileId: null, stats: newPlayerStats() }));
      startRun(s.tour, deps.rng, custom); nextMatch(s.tour);
      s.custom = { ...R.CUSTOM_DEFAULT };   // the live settings differ from the run's copy (#1667)
      startAndCheck(app, deps, name);
      expect(matchReplayRules(s).custom, name).toEqual(custom);
    }
  });

  it.each(['sunny', 'coral'])('career against %s: plays the opponent rules, level and personality', id => {
    const { app, deps } = setup('bot');
    app.session.custom = { ...R.CUSTOM_DEFAULT, on: true, ball: 1.6 };   // never read in a career match
    selectCareer(app.session, id);
    startAndCheck(app, deps, id);
    expect(matchReplayRules(app.session).custom).toEqual(careerRuleInputs(careerMatch(app.session)!).custom);
  });

  it.each([0, 1, 2])('weekly event at bot level %i: plays the event rules at that level', level => {
    const { app, deps } = setup('bot');
    app.session.custom = { ...R.CUSTOM_DEFAULT, on: true, ball: 1.6 };   // never read in an event match
    selectWeeklyEvent(app.session, weeklyEventAt(1794787200000), level);
    startAndCheck(app, deps, `L${level}`);
    expect(matchConfig(app).level).toBe(level);
  });

  // The online log writes `matchReplayRules` of the running online match; a real lockstep match is in online-log.test.ts.
  it('online: equals the config built from the handshake rules for every custom-rule combination', () => {
    for (const [name, custom] of COMBOS) {
      const { app } = setup('bot');
      app.session.mode = 'online';
      app.session.online.rules = { mode: 'online', custom: { ...custom }, turbo: false, setsMode: 1 };
      app.session.ballR = R.effBallR(app.session.online.rules); app.session.maxTouches = R.effMaxTouches(app.session.online.rules);
      const rules = matchReplayRules(app.session);
      expect(rules.level, name).toBe(R.ONLINE_LEVEL);
      expect(rules, name).not.toHaveProperty('personality');
      expect(JSON.stringify(rules), name).toBe(JSON.stringify(oldOnlineLogRules(app)));
      expect(matchConfig(app), name).toEqual(configFromRules(rules, [nameOf(app, 0), nameOf(app, 1)]));
      expect(matchConfig(app), name).toEqual(fieldByField(app));
    }
  });

  it('reads the ball radius and touch limit from the rules, not the session cache', () => {
    const { app } = setup('2p');
    app.session.custom = { ...R.CUSTOM_DEFAULT, on: true, ball: 1.6, touches: 2 };
    app.session.ballR = 1; app.session.maxTouches = 9;   // stale: applyCustomRules has not run
    const r = ruleInputs(app.session);
    expect(matchConfig(app)).toMatchObject({ ballR: R.effBallR(r), maxTouches: R.effMaxTouches(r) });
  });
});
