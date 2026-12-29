/** Bonus Run (#2976): what the picked bonuses and the rival's step change in the match, per side. */
import { describe, expect, it } from 'vitest';
import { BLOB_JUMP, BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_SPEED, BLOB_UP_Y, GROUND, NET_W, NET_X } from '../../../src/config/constants';
import { DIFF } from '../../../src/config/difficulty';
import { CUSTOM_DEFAULT, samePlayRules, type RuleInputs } from '../../../src/config/rules';
import { ballG } from '../../../src/sim/ball';
import { updateBlob } from '../../../src/sim/blob';
import { botProfileOf } from '../../../src/sim/bot';
import { checksumMatch } from '../../../src/sim/checksum';
import { blobBallCollision } from '../../../src/sim/collision';
import type { SimEvent } from '../../../src/sim/events';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { hypot } from '../../../src/sim/math';
import { replayMatch, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { Control, MatchConfig, Side } from '../../../src/sim/types';
import { cfgFrom } from './helpers';
import { IDLE, fresh, score } from './modifier-support';

const plain: ReplayRules = { mode: 'bot', turbo: false, setsMode: 1, level: 0, custom: { ...CUSTOM_DEFAULT } };
/** The rules of match `step` with `picks`; the step only has to leave room for the picks. */
const rules = (picks: string[] = [], step = 30): ReplayRules => ({ ...plain, level: step < 4 ? 0 : step < 7 ? 1 : 2, run: { v: 1, step, picks } } as ReplayRules);
const run = (picks: string[] = [], step = 30): MatchConfig => cfgFrom(rules(picks, step));
const times = (id: string, n: number): string[] => Array<string>(n).fill(id);

const RUN_RIGHT: Control = { axis: 1, jump: false, jumpHold: false, speed: 1 };
/** Speed of side `idx` one tick after it starts to run. */
function runSpeed(cfg: MatchConfig, idx: Side): number {
  const m = fresh();
  updateBlob(m.blobs[idx], idx, RUN_RIGHT, cfg, 0, []);
  return m.blobs[idx].vx;
}
/** Vertical speed of side `idx` after the first tick of a jump, `hold` keeps the key down. */
function jumpSpeed(cfg: MatchConfig, idx: Side, hold: boolean): number {
  const m = fresh();
  updateBlob(m.blobs[idx], idx, { axis: 0, jump: true, jumpHold: hold, speed: 1 }, cfg, 0, []);
  return m.blobs[idx].vy;
}
/** Side `idx` hits a ball that drops on its head: the ball speed, and whether it counts as a smash. */
function hit(cfg: MatchConfig, idx: Side, vy = 0): { speed: number; smash: boolean } {
  const m = fresh(), b = m.blobs[idx], out: SimEvent[] = [];
  b.vy = vy;
  Object.assign(m.ball, { x: b.x, y: GROUND - BLOB_UP_Y - BLOB_R_UP - 10, vx: 0, vy: 5 });
  blobBallCollision(m, idx, cfg, seededRng(1), out);
  return { speed: hypot(m.ball.vx, m.ball.vy), smash: out.some(e => e.kind === 'hit' && e.smash) };
}
/** Touches in a row side `idx` may play before the point goes to the other side. */
function touchesAllowed(cfg: MatchConfig, idx: Side): number {
  const m = fresh(), b = m.blobs[idx];
  for (let n = 1; n < 20; n++) {
    b.cd = 0;
    Object.assign(m.ball, { x: b.x, y: GROUND - BLOB_UP_Y - BLOB_R_UP - 10, vx: 0, vy: 5 });
    const out: SimEvent[] = [];
    blobBallCollision(m, idx, cfg, seededRng(1), out);
    if (out.some(e => e.kind === 'point')) return n - 1;
  }
  return Infinity;
}

describe('#2976 a match without `run`', () => {
  it('has no run part and compares as before', () => {
    expect('run' in cfgFrom(plain)).toBe(false);
    expect(samePlayRules(plain, { ...plain })).toBe(true);
  });
});

describe('#2976 the frame of a run match', () => {
  it('is one short set: first to 5, no lead of two', () => {
    const cfg = run();
    expect([cfg.targetScore, cfg.deuce, cfg.sets]).toEqual([5, false, 1]);
    const m = fresh();
    m.score = [4, 4];
    expect(score(m, 0, cfg).some(e => e.kind === 'gameOver')).toBe(true);
  });
  it('two matches are the same only with the same step and picks', () => {
    const a = rules(['feet', 'jump'], 3) as RuleInputs;
    expect(samePlayRules(a, rules(['feet', 'jump'], 3))).toBe(true);
    for (const b of [plain, rules(['feet', 'jump'], 4), rules(['feet'], 3), rules(['feet', 'net'], 3)]) expect(samePlayRules(a, b)).toBe(false);
  });
  it.each([
    ['another version', { v: 2, step: 1, picks: [] }],
    ['an unknown bonus', { v: 1, step: 5, picks: ['wings'] }],
    ['a level above the highest', { v: 1, step: 9, picks: times('net', 3) }],
    ['a pair over its limit', { v: 1, step: 9, picks: [...times('body', 3), ...times('net', 2)] }],
    ['more picks than wins', { v: 1, step: 2, picks: ['feet', 'jump'] }],
    ['step 0', { v: 1, step: 0, picks: [] }],
  ])('refuses %s instead of playing other rules', (_name, bad) => {
    expect(() => cfgFrom({ ...plain, run: bad } as ReplayRules)).toThrow(/run/);
  });
  it.each([
    ['a player\'s best of 3', { setsMode: 3 }],
    ['Turbo', { turbo: true }],
    ['custom rules', { custom: { ...CUSTOM_DEFAULT, on: true } }],
    ['a custom size that is switched off', { custom: { ...CUSTOM_DEFAULT, blob: 1.2 } }],
    ['a time limit', { custom: { ...CUSTOM_DEFAULT, on: true, time: 60 } }],
    ['the moves of the playtest', { moves: 1 }],
    ['two players', { mode: '2p' }],
    ['a tournament', { mode: 'tournament' }],
    ['an online match', { mode: 'online' }],
  ])('refuses a run with %s', (_name, other) => {
    expect(() => cfgFrom({ ...rules(['feet']), ...other } as ReplayRules)).toThrow(/run/);
  });
  it('replays bit for bit, and a bonus changes the match', () => {
    const frames = Array.from({ length: 900 }, (_, i) => [{ ...IDLE, axis: i % 80 < 40 ? 1 : -1, jump: i % 30 < 10 }, IDLE] as const);
    const sum = (picks: string[]) => checksumMatch(replayMatch({ seed: 5, rules: rules(picks), frames }));
    expect(sum(['feet'])).toBe(sum(['feet']));
    expect(sum(['feet'])).not.toBe(sum([]));
  });
});

describe('#2976 bonuses only for the player', () => {
  const others = (value: (cfg: MatchConfig, idx: Side) => number, id: string) => expect(value(run([id]), 1)).toBe(value(run(), 1));
  it.each([[1, 1.08], [2, 1.16], [3, 1.24]])('Quick Feet %i: run speed x%f', (n, k) => {
    expect(runSpeed(run(times('feet', n)), 0)).toBeCloseTo(BLOB_SPEED * k);
    others(runSpeed, 'feet');
  });
  it.each([[1, 1.08], [2, 1.16], [3, 1.25]])('High Jump %i: take-off speed x%f', (n, k) => {
    const gain = (cfg: MatchConfig, idx: Side) => jumpSpeed(cfg, idx, false) - jumpSpeed(run(), idx, false);
    expect(gain(run(times('jump', n)), 0)).toBeCloseTo(BLOB_JUMP * (k - 1));
    expect(gain(run(times('jump', n)), 1)).toBe(0);
  });
  it.each([[1, 0.85], [2, 0.7]])('Long Float %i: fall force x%f, only while the jump key is held', (n, k) => {
    const fall = (cfg: MatchConfig, idx: Side, hold: boolean) => jumpSpeed(cfg, idx, hold) - BLOB_JUMP;
    const cfg = run(times('float', n));
    expect(fall(cfg, 0, true)).toBeCloseTo(fall(run(), 0, true) * k);
    expect(fall(cfg, 0, false)).toBe(fall(run(), 0, false));
    expect(fall(cfg, 1, true)).toBe(fall(run(), 1, true));
  });
  it.each([[1, 1.12], [2, 1.24], [3, 1.35]])('Big Body %i: size x%f in the walls, the ball contact and the serve', (n, k) => {
    const cfg = run(times('body', n), 7);   // rival 7 has the normal size
    const wall = (c: MatchConfig, idx: Side) => { const m = fresh(), b = m.blobs[idx]; b.x = idx === 0 ? 0 : 800; updateBlob(b, idx, { ...RUN_RIGHT, axis: 0 }, c, 0, []); return idx === 0 ? b.x : 800 - b.x; };
    expect(wall(cfg, 0)).toBeCloseTo(BLOB_R_LOW * k);
    expect(wall(cfg, 1)).toBeCloseTo(BLOB_R_LOW);
    // A ball just above the big head and out of reach of the normal one
    const contact = (c: MatchConfig, idx: Side) => {
      const m = fresh();
      Object.assign(m.ball, { x: m.blobs[idx].x, y: GROUND - (BLOB_UP_Y + BLOB_R_UP) * k - c.ballR + 1, vx: 0, vy: 1 });
      blobBallCollision(m, idx, c, seededRng(1), []);
      return m.touches[idx];
    };
    expect([contact(cfg, 0), contact(run([], 7), 0), contact(cfg, 1)]).toEqual([1, 0, 0]);
    // The floating serve starts play at the touch: the same reach there
    const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']), rng = seededRng(1);
    restartMatch(m, cfg, rng);
    m.phase = 'serve'; m.timer = 45;
    m.blobs[0].y = 200 + (BLOB_UP_Y + BLOB_R_UP) * k + cfg.ballR - 6; m.blobs[0].onGround = false;
    stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(m.phase).toBe('play');
  });
  it.each([[1, 1.08], [2, 1.16]])('Hard Hit %i: ball speed x%f after the own hit, and no hit becomes a smash by it', (n, k) => {
    const cfg = run(times('hit', n));
    expect(hit(cfg, 0).speed).toBeCloseTo(hit(run(), 0).speed * k);
    expect(hit(cfg, 1).speed).toBe(hit(run(), 1).speed);
    for (const vy of [0, -4, -7, -10, -14]) expect(hit(cfg, 0, vy).smash).toBe(hit(run(), 0, vy).smash);
    expect([hit(cfg, 0, 0).smash, hit(cfg, 0, -14).smash]).toEqual([false, true]);
  });
  it.each([[1, 4], [2, 5]])('Extra Touch %i: %i touches', (n, max) => {
    expect(touchesAllowed(run(times('touch', n)), 0)).toBe(max);
    expect(touchesAllowed(run(times('touch', n)), 1)).toBe(3);
  });
  it.each([1, 2])('Head Start %i: points at the start', n => {
    const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']);
    restartMatch(m, run(times('start', n), 5), seededRng(1));
    expect(m.score).toEqual([n, 0]);
  });
  it('Second Chance changes nothing in the match itself', () => expect(run(['second'])).toEqual(run()));
});

describe('#2976 bonuses against the rival', () => {
  it.each([[1, 0.92], [2, 0.84]])('Heavy Boots %i: run speed x%f', (n, k) => {
    expect(runSpeed(run(times('boots', n)), 1)).toBeCloseTo(BLOB_SPEED * k);
    expect(runSpeed(run(times('boots', n)), 0)).toBe(BLOB_SPEED);
  });
  it.each([[1, 12], [2, 24]])('Dizzy Rival %i: aim error +%i px', (n, px) => {
    expect(botProfileOf(run(times('dizzy', n)), 1).err).toBeCloseTo(botProfileOf(run(), 1).err + px);
    expect(botProfileOf(run(times('dizzy', n)), 0).err).toBe(botProfileOf(run(), 0).err);
  });
});

describe('#2976 bonuses for both sides', () => {
  it('Low Net, Slow Ball, Big Ball', () => {
    const base = run();
    expect([1, 2].map(n => GROUND - run(times('net', n)).netTop)).toEqual([164, 146]);
    expect([1, 2].map(n => run(times('slow', n)).bounceK)).toEqual([0.92, 0.84]);
    [1.2, 1.4].forEach((k, i) => expect(run(times('ball', i + 1)).ballR).toBeCloseTo(base.ballR * k));
    expect(hit(run(['slow']), 1).speed).toBeCloseTo(hit(base, 1).speed * 0.92);
  });
  it.each([[1, 0.88], [2, 0.76]])('Feather Ball %i: only the ball falls slower, x%f', (n, k) => {
    const cfg = run(times('feather', n));
    expect(ballG(cfg)).toBeCloseTo(ballG(run()) * k);
    for (const idx of [0, 1] as const) expect(jumpSpeed(cfg, idx, false)).toBe(jumpSpeed(run(), idx, false));
  });
});

describe('#2976 the rival of each step', () => {
  it('starts each group with today\'s level and plays only on the right', () => {
    for (const [step, level] of [[1, 0], [4, 1], [7, 2]] as const) {
      const d = DIFF[level]!;
      expect(botProfileOf(run([], step), 1)).toMatchObject({ react: d.react, err: d.err, jumpP: d.jumpP, speed: d.speed });
    }
    expect(botProfileOf(run([], 10), 1).speed).toBeCloseTo(1.1);
    expect(botProfileOf(run([], 10), 0).speed).toBe(DIFF[2]!.speed);
  });
  it('rivals 8 to 10 and all after them have a bigger body, the player keeps the own size', () => {
    expect([7, 8, 9, 10, 40].map(s => run([], s).run!.size)).toEqual([[1, 1], [1, 1.05], [1, 1.1], [1, 1.15], [1, 1.15]]);
  });
  it('after rival 10 it starts with points and runs faster, in version 1 both up to a limit', () => {
    const start = (step: number) => { const m = fresh(); restartMatch(m, run([], step), seededRng(1)); return m.score; };
    expect([10, 11, 12, 13, 15, 17, 40, 999].map(s => start(s)[1])).toEqual([0, 1, 1, 2, 3, 4, 4, 4]);
    expect([11, 18, 19, 999].map(s => botProfileOf(run([], s), 1).speed / 1.1)).toEqual([1.03, 1.24, 1.24, 1.24].map(v => expect.closeTo(v)));
  });
  it('the player\'s own lead is added on the left', () => {
    const m = fresh();
    restartMatch(m, run(times('start', 2), 17), seededRng(1));
    expect(m.score).toEqual([2, 4]);
  });
});

/** Every combination of net, ball and body the player can have at the end, with both forces on the ball. */
const EXTREMES = [['net', 'net', 'ball', 'ball', 'body', 'body'], ['net', 'ball', 'body', 'body', 'body'], ['net', 'net', 'feather', 'feather', 'slow', 'slow'], []];
it.each(EXTREMES.flatMap(picks => [19, 60, 999].map(step => [step, picks] as const)))('#3094 match %i with %j: nothing passes through the net or the ground, and the rival stays in its half', (step, picks) => {
  const cfg = cfgFrom({ ...rules([...picks], step), mode: 'bots', run: { v: 2, step, picks: [...picks] } } as ReplayRules), k = cfg.run!.size[1];
  expect(2 * BLOB_R_LOW * k / (NET_X - NET_W / 2)).toBeLessThan(0.25);
  let ended = 0;
  for (let seed = 0; seed < 4; seed++) {
    const m = fresh(), rng = seededRng(seed), bad: string[] = [];
    restartMatch(m, cfg, rng);
    for (let f = 0; f < 40_000; f++) {
      const { x, y } = m.ball, rally = m.phase === 'play';
      const over = stepMatch(m, cfg, [IDLE, IDLE], rng).some(e => e.kind === 'gameOver');
      if (rally && m.phase === 'play' && y > cfg.netTop && m.ball.y > cfg.netTop && (x < NET_X) !== (m.ball.x < NET_X)) bad.push(`ball through the net at ${f}`);
      // A body can press the ball into the sand for one tick, in every kind of match; the next tick stops it there and gives the point
      const floor = GROUND - cfg.ballR + 1e-9;
      if (m.ball.y > floor && y > floor) bad.push(`ball stays in the ground at ${f}`);
      if (m.blobs[1].y > GROUND || m.blobs[1].x - BLOB_R_LOW * k < NET_X + NET_W / 2 - 1e-9) bad.push(`rival out of its half at ${f}`);
      if (over) { ended++; break; }
    }
    expect(bad).toEqual([]);
  }
  expect(ended).toBe(4);
});

/** Share of the ticks of one seeded match in which the rival of `step` turns round from one tick to the next. */
function turns(step: number): number {
  const m = fresh(), rng = seededRng(3), cfg = cfgFrom({ ...rules([], step), mode: 'bots', run: { v: step > 18 ? 2 : 1, step, picks: [] } } as ReplayRules);
  restartMatch(m, cfg, rng);
  for (let ticks = 1, n = 0; ; ticks++) {
    const before = m.blobs[1].vx, over = stepMatch(m, cfg, [IDLE, IDLE], rng).some(e => e.kind === 'gameOver');
    if (before * m.blobs[1].vx < 0) n++;
    if (over) return n / ticks;
  }
}
it.each([60, 999])('#3094 rival %i does not tremble: it turns round as rarely as rival 18', step => {
  expect(turns(step)).toBeLessThan(turns(18) + 0.01);
});

it('#2976 a big body reaches down to the ground like a normal one', () => {
  const m = fresh(), cfg = run(times('body', 3));
  Object.assign(m.ball, { x: m.blobs[0].x + (BLOB_R_LOW * 1.35 + cfg.ballR) - 1, y: GROUND - BLOB_LOW_Y * 1.35, vx: 0, vy: 0 });
  blobBallCollision(m, 0, cfg, seededRng(1), []);
  expect(m.touches[0]).toBe(1);
});
