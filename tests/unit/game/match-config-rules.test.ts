import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_PAIR } from '../../../src/config/bot-personality';
import { DIFF } from '../../../src/config/difficulty';
import * as R from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { isBot, matchConfig, matchReplayRules, nameOf, ruleInputs } from '../../../src/game/match-rules';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import { newGame } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import { effectiveBotLevel } from '../../../src/game/weekly-event';
import { configFromRules, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { MatchConfig } from '../../../src/sim/types';

// #2226: the live MatchConfig is built from the match's replay rules, the same way a replay builds it.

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

function setup(mode: 'bot' | 'bots' | '2p') {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  app.session.mode = mode; app.session.devs = ['wasd', 'arrows'];   // two keyboards: a 2p start has no input conflict
  app.session.personalityDraws = [['wall', 'smasher'], ['lobber', 'sprinter']];
  const deps = { rng, profileOf: () => null, openMenu: () => {}, closeMenu: () => {}, flashControlHint: () => {}, showTournamentUi: () => {}, pickPersonality: () => 'trickster' as const,
    replay: { meta: () => ({ id: 'r', createdAt: 0, build: 'test' }), save: () => {} } };
  return { app, deps };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('the live match config (#2226 AC-1)', () => {
  it.each(['bot', 'bots', '2p'] as const)('%s: equals the config built from the recorded replay rules for every custom-rule combination', mode => {
    const starts: ReplayRules[] = [];
    vi.spyOn(ReplayRecorder.prototype, 'start').mockImplementation((_seed, rules) => { starts.push(rules); });
    for (const [name, custom] of COMBOS) {
      const { app, deps } = setup(mode);
      app.session.custom = { ...custom };
      starts.length = 0;
      newGame(app, deps);
      expect(starts, name).toHaveLength(1);
      const names: [string, string] = [nameOf(app, 0), nameOf(app, 1)];
      expect(matchConfig(app), name).toEqual(configFromRules(starts[0]!, names));
      expect(matchConfig(app), name).toEqual(fieldByField(app));
    }
  });

  it('online: equals the config built from the handshake rules for every custom-rule combination', () => {
    for (const [name, custom] of COMBOS) {
      const { app } = setup('bot');
      app.session.mode = 'online';
      app.session.online.rules = { mode: 'online', custom: { ...custom }, turbo: false, setsMode: 1 };
      app.session.ballR = R.effBallR(app.session.online.rules); app.session.maxTouches = R.effMaxTouches(app.session.online.rules);
      const rules = matchReplayRules(app.session);
      expect(rules.level, name).toBe(R.ONLINE_LEVEL);
      expect(rules, name).not.toHaveProperty('personality');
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
