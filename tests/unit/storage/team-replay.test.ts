import { expect, it } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { ruleInputs } from '../../../src/game/match-rules';
import { createAppState } from '../../../src/game/state';
import { selectTeam } from '../../../src/game/team-match';
import { fromFlags } from '../../../src/sim/input-frame';
import { seededRng } from '../../../src/sim/rng';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { configFromRules, type FramePair, type PlaceFrames, type ReplayRules } from '../../../src/sim/replay';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import { encodeInputBody, inputFrames, scanInputBody } from '../../../src/storage/input-body';
import { decodeReplay, encodeReplay, validateReplayDoc, type ReplayMeta } from '../../../src/storage/replay-codec';
import { isReplay } from '../../../src/storage/replay-store';

installMoves(MOVES); installTeam(TEAM);

const F = (flags = 0, axis = 0): FramePair[0] => fromFlags(flags, axis, null), IDLE = F();
const four = [[F(1, -1), IDLE, F(2, 1), IDLE], [F(1, -1), IDLE, F(2, 1), IDLE], [IDLE, IDLE, IDLE, F(4)], [IDLE, F(2, 0.5), IDLE, F(4)]] as PlaceFrames[];
const rules: ReplayRules = { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, moves: 1, team: { v: 1, bots: [false, true, false, true] } };
const meta: ReplayMeta = { id: 'team', createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }],
  faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']], ballStyle: 0, build: 'test', marks: [], finalChecksum: 1, score: [15, 8], sets: [1, 0] };

it('keeps one track per place (#3000)', () => {
  const body = encodeInputBody(four);
  expect([...inputFrames(body, 4, 4)]).toEqual(four);
  expect(scanInputBody(body, 4, undefined, 4)).toBe(true);
});

it('leaves the text of two players as it is, and refuses more tracks there', () => {
  const two = four.map(([a, b]) => [a, b] as FramePair);
  expect(encodeInputBody(two)).toBe('F1A-sg,=,F0Asg,/F2Ae8');
  expect(scanInputBody(encodeInputBody(four), 4)).toBe(false);
  expect(() => [...inputFrames(encodeInputBody(four), 4)]).toThrow();
});

it('stores a team replay on the device and reads all four tracks back', () => {
  const doc = encodeReplay({ seed: 1, rules, frames: four }, meta), read = decodeReplay(JSON.parse(JSON.stringify(doc)));
  expect(read.frames).toEqual(four);
  expect(read.rules.team).toEqual(rules.team);
  expect(isReplay(doc)).toBe(true);
});

it('carries the numbers of the moves its match was started with (#3063)', () => {
  for (const moves of [1 as const, MOVES_STANDARD, { ...MOVES_STANDARD, crouchHeight: 0.4 }]) {
    const read = decodeReplay(JSON.parse(JSON.stringify(encodeReplay({ seed: 1, rules: { ...rules, moves }, frames: four }, meta))));
    expect(read.rules.moves).toEqual(moves);
    expect(configFromRules(read.rules)).toMatchObject({ isBot: [false, true, false, true], moves: expect.anything() as unknown });
  }
});

it('stores a match without the moves by the rules of the settings (#3338), as a document that builds from before it refuse', () => {
  const s = createAppState({ createFxState, rng: seededRng(1) }).session; selectTeam(s, [false, true, false, true], 1);
  s.custom = { ...s.custom, on: true, points: 5 };
  const doc = encodeReplay({ seed: 1, rules: ruleInputs(s), frames: four }, meta), read = decodeReplay(JSON.parse(JSON.stringify(doc)));
  expect([read.rules.moves, read.rules.custom.points, read.frames]).toEqual([undefined, 5, four]);
  expect(configFromRules(read.rules).targetScore).toBe(5);
  // What such a build asks of version 2: the line-up and the moves.
  expect([doc.version, 'moves' in doc.rules]).toEqual([2, false]);
});

it('marks a team replay so that a build without team matches refuses it', () => {
  const quiet = encodeReplay({ seed: 1, rules, frames: [[IDLE, IDLE, IDLE, IDLE]] }, meta);   // its body looks like one of two players
  expect(quiet.version).toBe(2);
  expect(validateReplayDoc({ ...quiet, version: 1 })).toBe(false);
  expect(encodeReplay({ seed: 1, rules: { ...rules, team: undefined, moves: undefined }, frames: [] }, meta).version).toBe(1);
});

it.each([{ v: 2, bots: [true, true, true, true] }, { v: 1, bots: [true, true] }, { v: 1, bots: [1, 0, 1, 0] }, {}, null, 1])('refuses a stored `team` it does not know: %j', team => {
  const doc = encodeReplay({ seed: 1, rules, frames: [] }, meta);
  expect(validateReplayDoc(doc)).toBe(true);
  expect(validateReplayDoc({ ...doc, rules: { ...rules, team } })).toBe(false);
});
