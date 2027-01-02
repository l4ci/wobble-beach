import { beforeEach, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { effCustom, matchConfig, ruleInputs } from '../../../src/game/match-rules';
import { snapshotOpenMatch } from '../../../src/game/open-match';
import { gameOver, giveUp, newGame, pauseGame, tickGame, toMainMenu } from '../../../src/game/session';
import { reactionsAvailable } from '../../../src/game/reaction-actions';
import { createAppState } from '../../../src/game/state';
import { countsForQuests, offRecord, takesTicket } from '../../../src/game/match-counts';
import { isPlaytest, playtestLevel, playtestMoves, renewPlaytest, selectPlaytestTeam } from '../../../src/game/playtest';
import { movesOn } from '../../../src/app/playtest-load';
import { selectTeam, teamMatch } from '../../../src/game/team-match';
import { checksumMatch } from '../../../src/sim/checksum';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { configFromRules, replayMatch, type PlaceFrames } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { TEAM } from '../../../src/sim/team';
import { installTeam } from '../../../src/sim/tower-port';
import type { InputFrame } from '../../../src/sim/types';
import { decodeReplay } from '../../../src/storage/replay-codec';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const LINE_UPS = [[false, true, true, true], [false, true, false, true], [false, false, true, true], [false, false, false, false]] as const;

function setup() {
  const rng = seededRng(1), app = createAppState({ createFxState, rng });
  const deps = { rng, profileOf: () => null, openMenu() {}, closeMenu() {}, flashControlHint() {}, showTournamentUi() {},
    replay: { meta: () => ({ id: 'r', createdAt: 1, build: 'test' }), save: () => true } };
  return { app, s: app.session, deps: deps as unknown as Parameters<typeof newGame>[1] & Parameters<typeof toMainMenu>[1] & Parameters<typeof tickGame>[1] };
}

// Runs first: the code of a team match is not installed yet.
it('does not start a team match while its code is not loaded (#3000)', () => {
  installMoves(MOVES);
  const { app, s, deps } = setup(), before = s.match.phase;
  selectTeam(s, LINE_UPS[0], 1);
  expect(newGame(app, deps)).toBe(false);
  expect([s.match.phase, s.match.blobs.length, s.record]).toEqual([before, 2, null]);
});

beforeEach(() => { installMoves(MOVES); });

it.each(LINE_UPS)('starts the line-up %s %s %s %s with the rules of the settings and without the moves (#3338)', (...bots) => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  s.turbo = true; s.setsMode = 5;
  selectTeam(s, bots, 2);
  expect(newGame(app, deps)).toBe(true);
  expect(ruleInputs(s)).toMatchObject({ turbo: true, setsMode: 5, team: { v: 1, bots }, custom: { on: false } });
  expect(ruleInputs(s).moves).toBeUndefined();
  expect(matchConfig(app)).toMatchObject({ level: 2, sets: 5, isBot: [...bots] });
  expect([isPlaytest(s), movesOn(s)()]).toEqual([false, false]);
  expect(s.match.blobs.length).toBe(4);
  expect(snapshotOpenMatch(app)).toBeNull();   // a reload does not bring it back
});

it('plays by the Custom rules of the settings (#3338)', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  s.custom = { ...s.custom, on: true, points: 5, time: 90, arena: 3 };
  selectTeam(s, LINE_UPS[0], 1);
  expect(newGame(app, deps)).toBe(true);
  expect(matchConfig(app)).toMatchObject({ targetScore: 5, timeLimit: configFromRules(ruleInputs(s)).timeLimit });
  expect(matchConfig(app).timeLimit).toBeGreaterThan(0);
  expect(effCustom(app)?.arena).toBe(3);
});

it('a playtest of two against two has the moves and fixed rules, counts for nothing and is not recorded (#3338)', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  s.turbo = true; s.setsMode = 5; s.custom = { ...s.custom, on: true, points: 5 };
  selectPlaytestTeam(s, { bots: [true, true, false, true], level: 2 });
  expect(newGame(app, deps)).toBe(true);
  expect(ruleInputs(s)).toMatchObject({ turbo: false, setsMode: 1, moves: MOVES_STANDARD, team: { v: 1, bots: [true, true, false, true] }, custom: { on: false } });
  expect([isPlaytest(s), movesOn(s)(), offRecord(s), countsForQuests(s), takesTicket(s), playtestLevel(s), s.match.blobs.length]).toEqual([true, true, true, false, false, 2, 4]);
  expect([s.record?.ticket ?? null, s.record?.snapshot(s.match, s.match.phase) ?? null, snapshotOpenMatch(app)]).toEqual([null, null, null]);
  // A rematch takes the numbers that are active by then, as the playtest against one bot does.
  const numbers = { ...MOVES_STANDARD };
  s.playtestNumbers = numbers;
  renewPlaytest(s);
  expect(playtestMoves(s)).toBe(numbers);
  expect(teamMatch(s)?.bots).toEqual([true, true, false, true]);
});

it('takes no server ticket, which knows two players only', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  selectTeam(s, LINE_UPS[0], 1);
  newGame(app, { ...deps, ticket: { id: 't', seed: 7, initialFrame: 3 } } as unknown as typeof deps);
  expect(s.record?.ticket).toBeNull();
});

it('records the inputs of all four places', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  selectTeam(s, LINE_UPS[3], 1);
  newGame(app, deps);
  const record = s.record!;
  for (let t = 0; t < 400; t++) tickGame(app, { ...deps, updateDecor() {}, controls: () => [IDLE, IDLE, { ...IDLE, axis: t % 60 < 30 ? 1 : -1 }, IDLE], sinks: new Proxy({ hud: s.hud, faces: s.faces } as Record<string | symbol, unknown>, { get: (o, k) => o[k] ?? (() => 0) }) } as unknown as typeof deps);
  const doc = record.snapshot(s.match, s.match.phase)!;
  expect(new Set(decodeReplay<PlaceFrames>(doc).frames.map(f => f[2]!.axis))).toEqual(new Set([1, -1]));
  expect(checksumMatch(replayMatch(decodeReplay(doc)))).toBe(doc.finalChecksum);
});

it('leaves two plain wobbles behind in the menu', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  selectTeam(s, LINE_UPS[1], 1);
  newGame(app, deps);
  s.match.blobs[2]!.tw!.on = 1; s.match.blobs[0].tw!.hold = 1; s.match.blobs[1].x = 1000;
  toMainMenu(app, deps);
  expect(teamMatch(s)).toBeNull();
  expect([s.match.blobs.length, s.match.bots.length]).toEqual([2, 2]);
  for (const b of s.match.blobs) { expect(b.tw).toBeUndefined(); expect(b.mv).toBeUndefined(); expect(b.x).toBeLessThan(800); }
  expect(ruleInputs(s)).not.toHaveProperty('team');
});

it('pays nothing and counts for nothing, played to the end or given up', () => {
  installTeam(TEAM);
  const calls = { recordProfileGame: vi.fn(), recordGiveUp: vi.fn(), saveStreak: vi.fn(), tourRecord() {}, burstConfetti() {}, buzz() {} };
  for (const end of ['played', 'given up']) {
    const { app, s, deps } = setup(), all = { ...deps, ...calls } as unknown as Parameters<typeof gameOver>[3] & Parameters<typeof giveUp>[1] & Parameters<typeof pauseGame>[1];
    selectTeam(s, LINE_UPS[0], 1);
    newGame(app, deps);
    expect(offRecord(s)).toBe(true);
    s.match.phase = 'play'; s.match.score = [3, 2];
    if (end === 'played') { s.match.phase = 'over'; gameOver(app, 0, s.match.stats, all); }
    else { pauseGame(app, all); expect(giveUp(app, all, null)).toBe(true); }
  }
  for (const f of [calls.recordProfileGame, calls.recordGiveUp, calls.saveStreak]) expect(f).not.toHaveBeenCalled();
});

it('has no reactions in any line-up: a bubble belongs to a side, and a sent one counts for an achievement', () => {
  installTeam(TEAM);
  for (const bots of LINE_UPS) {
    const { app, s, deps } = setup();
    selectTeam(s, bots, 1); newGame(app, deps); s.match.phase = 'play';
    expect(reactionsAvailable(app)).toBe(false);
  }
});
