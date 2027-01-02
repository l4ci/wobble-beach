import { expect, it } from 'vitest';
import { checksumMatch } from '../../../src/sim/checksum';
import { samePlayRules, type RuleInputs } from '../../../src/config/rules';
import { parseRules } from '../../../src/net/handshake';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules, replayMatch, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { TEAM } from '../../../src/sim/team';
import { installTeam, TEAM_VERSION } from '../../../src/sim/tower-port';
import type { InputFrame } from '../../../src/sim/types';
import { IDLE, soloConfig, TEAM_W } from './support/team';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';

const LINE_UPS = [[false, true, true, true], [false, true, false, true], [false, false, true, true], [false, false, false, false]] as const;
const rules = (over: Partial<ReplayRules> = {}): ReplayRules =>
  ({ mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, team: { v: TEAM_VERSION, bots: LINE_UPS[0] }, ...over });

// Runs first: nothing is installed yet.
it('refuses a team match while its code is not loaded (#3000)', () => {
  installMoves(MOVES);
  expect(() => configFromRules(rules())).toThrow('team rules 1 are not loaded');
});

it('refuses another version of the team rules, and plays with and without the moves (#3338)', () => {
  installTeam(TEAM);
  expect(() => configFromRules(rules({ team: { v: 2, bots: LINE_UPS[0] } }))).toThrow('team rules 2 are not loaded');
  expect(configFromRules(rules()).moves).toBeUndefined();
  expect(configFromRules(rules({ moves: 1 })).moves).toBeDefined();
});

it.each(LINE_UPS)('gives the four places to bots as %s %s %s %s', (...bots) => {
  installTeam(TEAM);
  const cfg = configFromRules(rules({ team: { v: 1, bots } })), m = newMatchState([['a', 'b'], ['c', 'd']], ['L', 'R']);
  restartMatch(m, cfg, seededRng(1));
  expect(cfg.isBot).toEqual([...bots]);
  expect(cfg.team?.w).toBe(TEAM_W);
  expect([m.blobs.length, cfg.personality.length]).toEqual([4, 4]);
});

it('replays the inputs of all four places', () => {
  installTeam(TEAM);
  const r = rules({ team: { v: 1, bots: LINE_UPS[3] } }), go = (axis: number): InputFrame => ({ ...IDLE, axis, right: axis > 0, left: axis < 0 });
  const frames = Array.from({ length: 300 }, (_, t) => [IDLE, IDLE, go(t % 80 < 40 ? 1 : -1), IDLE] as [InputFrame, InputFrame, InputFrame, InputFrame]);
  const cfg = configFromRules(r), m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']), rng = seededRng(5);
  restartMatch(m, cfg, rng);
  for (const f of frames) stepMatch(m, cfg, f, rng);
  expect(checksumMatch(replayMatch({ seed: 5, rules: r, frames }))).toBe(checksumMatch(m));
  expect(checksumMatch(replayMatch({ seed: 5, rules: r, frames: frames.map(() => [IDLE, IDLE, IDLE, IDLE]) }))).not.toBe(checksumMatch(m));
});

it('leaves a match of two as it was', () => { expect(soloConfig()).not.toHaveProperty('team'); });

it('compares the line-up and the version', () => {
  const a: RuleInputs = rules();
  expect(samePlayRules(a, rules())).toBe(true);
  for (const team of [undefined, { v: 2, bots: LINE_UPS[0] }, { v: 1, bots: LINE_UPS[1] }]) expect(samePlayRules(a, rules({ team }))).toBe(false);
});

it.each([{ v: 1, bots: [true, true, true, true] }, { v: 9 }, 1, null])('an online match refuses `team` %j until both devices can play it', team => {
  const plain = { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 };
  expect(parseRules(plain)).not.toBeNull();
  expect(parseRules({ ...plain, moves: 1, team })).toBeNull();
});
