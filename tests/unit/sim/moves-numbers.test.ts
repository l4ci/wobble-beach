/** The numbers of the playtest moves in the rules of a match (#3063): version 1 is fixed, from version 2 on a match carries them. */
import { describe, expect, it } from 'vitest';
import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, GROUND, W } from '../../../src/config/constants';
import * as config from '../../../src/config/moves';
import { CUSTOM_DEFAULT, samePlayRules } from '../../../src/config/rules';
import { blobGeometry } from '../../../src/render/skins/geometry';
import { checksumMatch, FNV_OFFSET, mix } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { configFromRules, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchConfig, MatchState } from '../../../src/sim/types';

installMoves(MOVES);
const { MOVES_STANDARD, MOVE_NUMBERS, isMovesRules, sameMoves } = config;
type MovesRules = config.MovesRules;
const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const keys = Object.keys(MOVE_NUMBERS ?? {}) as config.MoveNumber[];
const rulesOf = (moves: MovesRules, mode: ReplayRules['mode'] = '2p'): ReplayRules => ({ mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 2, moves });
const set = (over: Partial<Record<config.MoveNumber, number>>): MovesRules => ({ ...(MOVES_STANDARD as object), ...over }) as MovesRules;
function start(cfg: MatchConfig, seed = 1): { m: MatchState; rng: ReturnType<typeof seededRng> } {
  const m = newMatchState([['a', 'b'], ['c', 'd']], ['A', 'B']), rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  return { m, rng };
}
/** Wobble 0 after it held the crouch until it was fully down. */
function crouched(moves: MovesRules) {
  const cfg = configFromRules(rulesOf(moves)), { m, rng } = start(cfg);
  for (let i = 0; i < 400 && m.blobs[0].mv!.low < 1; i++) stepMatch(m, cfg, [{ ...IDLE, crouch: true }, IDLE], rng);
  const b = m.blobs[0], s = cfg.moves!.shape(b), { low, long } = b.cos;
  const draw = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0, low, long }, 0, 0), rest = blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0);
  const top = (g: typeof draw) => -(g.uy - BLOB_R_UP) * g.sy;
  return { full: b.mv!.low, body: s.upY + s.upR, drawn: top(draw), standing: top(rest), standingBody: BLOB_UP_Y + BLOB_R_UP, wide: draw.sx / rest.sx, half: s.lowR + s.half, drawnHalf: BLOB_R_LOW * draw.sx };
}

describe('the height of a crouch', () => {
  it('is 30 % lower and at most 16 % wider with the standard numbers (AC-1)', () => {
    const c = crouched(MOVES_STANDARD);
    console.log(`crouch: drawn ${((1 - c.drawn / c.standing) * 100).toFixed(1)} % lower, ${((c.wide - 1) * 100).toFixed(1)} % wider; top drawn ${c.drawn.toFixed(2)}, body ${c.body.toFixed(2)}`);
    expect(c.full).toBe(1);
    expect(1 - c.drawn / c.standing).toBeCloseTo(0.3, 6);
    expect(c.wide - 1).toBeLessThan(0.16);
  });
  it.each([0.1, 0.3, 0.46])('gives the ball the same top edge as the drawing at %f (AC-2)', crouchHeight => {
    const c = crouched(set({ crouchHeight }));
    expect(1 - c.drawn / c.standing).toBeCloseTo(crouchHeight, 6);
    expect(Math.abs(c.body - c.drawn)).toBeLessThanOrEqual(Math.abs(c.standingBody - c.standing) + 1e-9);
    expect(Math.abs(c.half - c.drawnHalf)).toBeLessThan(1);
  });
  it('stays 46 % in version 1, for the drawing and for the ball (AC-3)', () => {
    const c = crouched(1);
    expect(1 - c.drawn / c.standing).toBeCloseTo(0.46, 6);
    expect(c.body).toBe(48);
  });
});

describe('the numbers in the rules', () => {
  it('are complete: a match carries every one of them', () => {
    expect(isMovesRules(MOVES_STANDARD)).toBe(true);
    expect(Object.keys(MOVES_STANDARD).sort()).toEqual([...keys, 'v'].sort());
  });
  it.each(keys)('%s is refused outside its range, off its step, missing or as text', key => {
    const { min, max, step } = MOVE_NUMBERS[key];
    for (const v of [min, max, Math.round((min + step) * 100) / 100]) expect(isMovesRules(set({ [key]: v }))).toBe(true);
    for (const v of [min - step, max + step, min + step / 2, NaN, Infinity, `${min}`, null, undefined]) expect(isMovesRules({ ...(MOVES_STANDARD as object), [key]: v })).toBe(false);
    const { [key]: _, ...rest } = MOVES_STANDARD as Record<string, number>;
    expect(isMovesRules(rest)).toBe(false);
  });
  it('refuse an unknown version, an unknown field and anything else', () => {
    expect(isMovesRules(1)).toBe(true);
    for (const v of [0, 2, 3, '1', null, undefined, [], {}, { v: 2 }, { ...(MOVES_STANDARD as object), v: 1 }, { ...(MOVES_STANDARD as object), v: 3 }, { ...(MOVES_STANDARD as object), jump: 1 }]) expect(isMovesRules(v)).toBe(false);
  });
  it('are part of the comparison of two rule sets, whatever the order of the fields', () => {
    const turned = Object.fromEntries(Object.entries(MOVES_STANDARD).reverse()) as unknown as MovesRules;
    expect(sameMoves(MOVES_STANDARD, turned)).toBe(true);
    expect(sameMoves(1, MOVES_STANDARD)).toBe(false);
    expect(sameMoves(undefined, 1)).toBe(false);
    expect(samePlayRules(rulesOf(MOVES_STANDARD), rulesOf(turned))).toBe(true);
    expect(samePlayRules(rulesOf(MOVES_STANDARD), rulesOf(set({ diveLength: 201 })))).toBe(false);
  });
  it('never start a match when they are refused', () => {
    expect(() => configFromRules(rulesOf(set({ diveLength: 9999 })))).toThrow('moves');
    expect(() => configFromRules(rulesOf(2 as unknown as MovesRules))).toThrow('moves');
  });
  it('count per match: two sets side by side do not mix', () => {
    const slide = (cfg: MatchConfig): number => {
      const { m, rng } = start(cfg); m.phase = 'point'; m.ball.x = 700; m.ball.y = 60; m.blobs[0].x = 80;
      for (let i = 0; i < 60; i++) { m.timer = 9999; stepMatch(m, cfg, [{ ...IDLE, axis: i ? 0 : 1, dive: i === 0 }, IDLE], rng); }
      return m.blobs[0].x - 80;
    };
    const short = configFromRules(rulesOf(set({ diveLength: 80 }))), long = configFromRules(rulesOf(set({ diveLength: 240 })));
    expect(slide(short)).toBeCloseTo(80, 0); expect(slide(long)).toBeCloseTo(240, 0); expect(slide(short)).toBeCloseTo(80, 0);
  });
});

describe('a match stays sound at both ends of every range', () => {
  const ends = keys.flatMap(k => (['min', 'max'] as const).map(end => [k, end] as const));
  const all = (end: 'min' | 'max') => Object.fromEntries(keys.map(k => [k, MOVE_NUMBERS[k][end]]));
  const cases: [string, Partial<Record<config.MoveNumber, number>>][] = [
    ...ends.map(([k, end]): [string, Partial<Record<config.MoveNumber, number>>] => [`${k} ${end}`, { [k]: MOVE_NUMBERS[k][end] }]),
    ['all min', all('min')], ['all max', all('max')], ['fastest slide', { diveLength: MOVE_NUMBERS.diveLength.max, diveTicks: MOVE_NUMBERS.diveTicks.min }],
  ];
  it.each(cases)('%s', (_name, over) => {
    const play = (): number[] => {
      const cfg = configFromRules(rulesOf(set(over), 'bots')), { m, rng } = start(cfg, 7), hand = seededRng(3), sums: number[] = [];
      cfg.isBot = [false, true];   // one side presses everything at random, the other is the Hard bot
      let done = false;
      for (let t = 0; t < 20_000 && !done; t++) {
        const jumpPressed = hand.next() < 0.08, axis = Math.round((hand.next() * 2 - 1) * 8) / 8;
        const input = { ...IDLE, axis, jump: jumpPressed || hand.next() < 0.3, jumpPressed, crouch: hand.next() < 0.4, dive: hand.next() < 0.05 };
        done = stepMatch(m, cfg, [input, IDLE], rng).some(e => e.kind === 'gameOver');
        const { ball } = m;
        for (const v of [ball.x, ball.y, ball.vx, ball.vy, ...m.blobs.flatMap(b => [b.x, b.y, b.vx, b.vy, b.cos.low ?? 0, b.cos.cool ?? 0])]) if (!Number.isFinite(v)) throw new Error(`tick ${t}: not a number`);
        if (ball.x < 0 || ball.x > W || ball.y > GROUND + BLOB_LOW_Y || Math.hypot(ball.vx, ball.vy) > 60) throw new Error(`tick ${t}: ball at ${ball.x}, ${ball.y}, speed ${Math.hypot(ball.vx, ball.vy)}`);
        for (const b of m.blobs) if (b.x < 0 || b.x > W || b.y > GROUND) throw new Error(`tick ${t}: wobble at ${b.x}, ${b.y}`);
        if (t % 50 === 0) sums.push(checksumMatch(m));
      }
      expect(done).toBe(true);
      return sums;
    };
    expect(play()).toEqual(play());
  });
});

/** A recorded match must play as recorded. A red line here means: the change needs a new version of the moves, never a new checksum. */
it.each([['version 1', 1, 954341463], ['the standard numbers of version 2', MOVES_STANDARD, 61148590]] as const)('%s ends 30 seeded matches in the same checksum as when it was released (#3063)', (_name, moves, released) => {
  const cfg = configFromRules({ ...rulesOf(moves, 'bot'), setsMode: 5 }), used = new Set<string>();
  let sum = FNV_OFFSET;
  for (let seed = 1; seed <= 30; seed++) {
    const { m, rng } = start(cfg, seed), hand = seededRng(seed + 100);
    for (let t = 0; t < 6000; t++) {
      const jumpPressed = hand.next() < 0.15, axis = Math.round((hand.next() * 2 - 1) * 8) / 8;
      const input = { ...IDLE, axis, jump: jumpPressed || hand.next() < 0.3, jumpPressed, crouch: hand.next() < 0.4, dive: hand.next() < 0.05 };
      for (const e of stepMatch(m, cfg, [input, IDLE], rng)) if (e.kind === 'move') used.add(e.move);
    }
    sum = mix(sum, checksumMatch(m));
  }
  expect({ used: [...used].sort(), sum: sum >>> 0 }).toEqual({ used: ['dive', 'down', 'save', 'slide', 'soft', 'spike', 'swing', 'weak'], sum: released });
});
