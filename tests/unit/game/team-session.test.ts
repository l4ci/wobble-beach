import { beforeEach, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { matchConfig, ruleInputs } from '../../../src/game/match-rules';
import { snapshotOpenMatch } from '../../../src/game/open-match';
import { gameOver, newGame, tickGame, toMainMenu } from '../../../src/game/session';
import { reactionsAvailable } from '../../../src/game/reaction-actions';
import { createAppState } from '../../../src/game/state';
import { offRecord } from '../../../src/game/match-counts';
import { selectTeam, teamMatch } from '../../../src/game/team-match';
import { checksumMatch } from '../../../src/sim/checksum';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { replayMatch, type PlaceFrames } from '../../../src/sim/replay';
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

it.each(LINE_UPS)('starts the line-up %s %s %s %s with standard rules', (...bots) => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  s.turbo = true; s.setsMode = 5;
  selectTeam(s, bots, 2);
  expect(newGame(app, deps)).toBe(true);
  expect(ruleInputs(s)).toMatchObject({ turbo: false, setsMode: 1, moves: MOVES_STANDARD, team: { v: 1, bots }, custom: { on: false } });
  expect(matchConfig(app)).toMatchObject({ level: 2, isBot: [...bots] });
  expect(s.match.blobs.length).toBe(4);
  expect(snapshotOpenMatch(app)).toBeNull();   // a reload does not bring it back
});

it('plays on a server ticket, and its log keeps the inputs of all four places (#3327)', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  selectTeam(s, LINE_UPS[3], 1);
  newGame(app, { ...deps, ticket: { id: 't', seed: 7, initialFrame: 3 } } as unknown as typeof deps);
  for (let t = 0; t < 30; t++) tickGame(app, { ...deps, updateDecor() {}, controls: () => [IDLE, IDLE, { ...IDLE, axis: 1 }, { ...IDLE, crouch: true }], sinks: new Proxy({ hud: s.hud, faces: s.faces } as Record<string | symbol, unknown>, { get: (o, k) => o[k] ?? (() => {}) }) } as unknown as Parameters<typeof tickGame>[1]);
  const { ticket } = s.record!;
  expect(ticket).toMatchObject({ id: 't' });
  expect(ticket!.frames).toHaveLength(30);
  for (const f of ticket!.frames) expect(f).toEqual([IDLE, IDLE, { ...IDLE, axis: 1 }, { ...IDLE, crouch: true }]);
});

it('takes no ticket when only guests play', () => {
  installTeam(TEAM);
  const { app, s, deps } = setup();
  selectTeam(s, LINE_UPS[1], 1, { own: null });
  newGame(app, { ...deps, ticket: { id: 't', seed: 7, initialFrame: 3 } } as unknown as typeof deps);
  expect(s.record?.ticket).toBeNull();
  expect(ruleInputs(s).team).not.toHaveProperty('own');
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

it.each([[0, 0], [2, 0], [1, 1], [3, 1]] as const)('the streak against the bot follows the side of the player at place %i (#3327)', (own, side) => {
  installTeam(TEAM);
  for (const winner of [0, 1] as const) {
    const { app, s, deps } = setup(), recordProfileGame = vi.fn(), saveStreak = vi.fn();
    selectTeam(s, [0, 1, 2, 3].map(p => p !== own) as unknown as (typeof LINE_UPS)[0], 1);
    s.streaks[1] = { cur: 4, best: 4 };
    newGame(app, deps);
    expect(offRecord(s)).toBe(false);
    s.match.phase = 'over';
    gameOver(app, winner, s.match.stats, { ...deps, recordProfileGame, saveStreak, tourRecord() {}, burstConfetti() {}, buzz() {} } as unknown as Parameters<typeof gameOver>[3]);
    expect(recordProfileGame).toHaveBeenCalledExactlyOnceWith(winner, s.match.stats);
    expect(saveStreak).toHaveBeenCalledExactlyOnceWith(1, winner === side ? { cur: 5, best: 5 } : { cur: 0, best: 4 });
  }
});

it('has no reactions in any line-up: a bubble belongs to a side, and a sent one counts for an achievement', () => {
  installTeam(TEAM);
  for (const bots of LINE_UPS) {
    const { app, s, deps } = setup();
    selectTeam(s, bots, 1); newGame(app, deps); s.match.phase = 'play';
    expect(reactionsAvailable(app)).toBe(false);
  }
});
