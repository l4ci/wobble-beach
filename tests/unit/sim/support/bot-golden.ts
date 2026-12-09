import { CUSTOM_DEFAULT, type CustomRules } from '../../../../src/config/rules';
import { botControl } from '../../../../src/sim/bot';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { seededRng, sequenceRng } from '../../../../src/sim/rng';
import type { BallState, BlobState, BotPlan, BotState, Control, InputFrame, MatchState, Phase, Side } from '../../../../src/sim/types';
import { cfgFrom } from '../helpers';

/**
 * Both bot fixtures are recorded from this sim (#770 ruling), no longer from `legacy/`: the wiggle, cheer and sulk
 * moves have no legacy counterpart. Re-record with `RECORD_BOT_GOLDEN=1 pnpm vitest run tests/unit/sim/record-bot-golden.test.ts`
 * and review the diff: any change means the bot moves or draws differently.
 */

type BlobFields = Pick<BlobState, 'x' | 'y' | 'vx' | 'vy' | 'onGround' | 'cd' | 'wobV' | 'swayV'>;

export interface BotCase {
  level: number; idx: Side; randoms: number[];
  state: { ball: BallState; blobs: BlobFields[]; bots: BotState[]; score: [number, number]; frame: number; gameState: Phase; server: Side };
  out: Control; consumed: number; botsAfter: BotState[];
}

const PLANS: BotPlan[] = ['flat', 'lob', 'wall'];
const REACT = [14, 7, 3];
const R = [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.45, 0.2];

/** Runs `botControl` on a case's state with its scripted randoms. */
export function runBotCase(c: Pick<BotCase, 'level' | 'idx' | 'randoms' | 'state'>): Pick<BotCase, 'out' | 'consumed' | 'botsAfter'> {
  const cfg = cfgFrom({ simVersion: 4, mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: c.level });
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
  m.phase = c.state.gameState; m.frame = c.state.frame; m.score = [...c.state.score]; m.server = c.state.server;
  Object.assign(m.ball, c.state.ball);
  c.state.blobs.forEach((b, i) => Object.assign(m.blobs[i]!, b));
  c.state.bots.forEach((b, i) => Object.assign(m.bots[i]!, b));
  const rng = sequenceRng(c.randoms);
  const out = botControl(m, c.idx, cfg, rng);
  return { out: { ...out }, consumed: rng.count, botsAfter: m.bots.map(b => ({ ...b })) };
}

/** 60 input states: levels 0..2 x 20, covering both sides, all plans, serve/play and the two after-point phases, waiting or chasing, idle timer 0 or running. */
export function botCases(): BotCase[] {
  const cases: BotCase[] = [];
  for (let level = 0; level < 3; level++) {
    for (let i = 0; i < 20; i++) {
      const idx = (i % 2) as Side, sg = idx === 0 ? -1 : 1, react = REACT[level]!;
      const gate = (i >> 1) % 2 === 0;
      const frame = react * (3 + level) - idx * 3 + (gate ? 0 : 1);
      const jumpish = i % 4 === 1 || i % 4 === 2;
      const ownSide = jumpish || i % 5 !== 4;
      const bx = ownSide ? (idx === 0 ? 120 + (i * 37) % 230 : 430 + (i * 41) % 300) : (idx === 0 ? 450 + (i * 29) % 300 : 60 + (i * 31) % 300);
      const blobX = jumpish ? Math.max(40, Math.min(760, bx + ((i * 13) % 100) - 50)) : (idx === 0 ? 200 : 600) + ((i * 17) % 60) - 30;
      const air = !jumpish && i % 6 === 3;
      const ball: BallState = { x: bx, y: jumpish ? 220 + (i * 11) % 150 : 150 + (i * 53) % 300, vx: (i % 2 ? -1 : 1) * (3 + (i * 7) % 7), vy: -8 + (i * 5) % 17, ang: 0, lastHitBy: -1, grounded: false };
      if (jumpish) ball.vy = -1 + (i % 3);
      const me: BlobFields = { x: blobX, y: air ? 400 : 500, vx: air ? -sg * 2 : 0, vy: air ? (i % 2 ? -5 : 4) : 0, onGround: !air, cd: 0, wobV: 0, swayV: 0 };
      const other: BlobFields = { ...me, x: idx === 0 ? 600 : 200, y: 500, vx: 0, vy: 0, onGround: true };
      const blobs = idx === 0 ? [me, other] : [other, me];
      const mine: BotState = {
        target: sg < 0 ? 180 : 620, noise: ((i % 5) - 2) * 3, hitCd: jumpish ? (i % 8 === 2 ? 15 : 0) : (i % 3 === 0 ? 0 : (i % 3) * 10), plan: PLANS[i % 3]!,
        idleT: i % 3 === 0 || i % 8 > 3 ? 0 : i % 7, wig: ((i % 5) - 2) * 9, waiting: i % 2 === 0,
      };
      const bots: BotState[] = [
        { target: 180, noise: 0, hitCd: 0, plan: 'flat', idleT: 0, wig: 0, waiting: false },
        { target: 620, noise: 0, hitCd: 0, plan: 'flat', idleT: 0, wig: 0, waiting: false },
      ];
      bots[idx] = mine;
      const score: [number, number] = [[3, 3], [9, 2], [2, 9], [14, 14], [0, 0]][i % 5] as [number, number];
      const gameState: Phase = i % 7 === 6 ? 'serve' : i % 8 > 3 && i % 8 < 6 ? 'point' : i % 11 === 10 ? 'setend' : 'play';
      const randoms = [R[i % 8]!, R[(i + 3) % 8]!, R[(i + 5) % 8]!, R[(i + 1) % 8]!];
      const state = { ball, blobs, bots, score, frame, gameState, server: (i % 3 === 0 ? idx : 1 - idx) as Side };
      cases.push({ level, idx, randoms, state, ...runBotCase({ level, idx, randoms, state }) });
    }
  }
  return cases;
}

// ---------- bots-vs-bots ----------

export const BOTS_SEED = 3;
export const BOTS_TICKS = 3000;
// The rules as recorded, without the modifier fields of #1691 to #1693: a missing field plays as the default.
const PRE_MODIFIER_CUSTOM = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 } as CustomRules;
export const BOTS_CONFIG = { mode: 'bots' as const, level: 1, setsMode: 1 as const, turbo: false, targetScore: 15, custom: PRE_MODIFIER_CUSTOM, MAX_TOUCHES: 3, BALL_R: 28 };

export type Tick = { frame: number; state: string; score: [number, number]; draws: number; ball: number[]; blobs: number[][] };
export type Full = Record<string, unknown> & { frame: number; score: [number, number]; bots: BotState[]; blobs: Record<string, unknown>[] };
export interface BotsRun { seed: number; config: typeof BOTS_CONFIG; init: Full; ticks: Tick[]; full: Record<string, Full> }

const BLOB_KEYS = ['x', 'y', 'vx', 'vy', 'onGround', 'cd', 'wobV', 'swayV'] as const;   // cosmetics come from b.cos

function tick(m: MatchState, draws: number): Tick {
  const b = m.ball;
  return { frame: m.frame, state: m.phase, score: [...m.score], draws, ball: [b.x, b.y, b.vx, b.vy], blobs: m.blobs.map(o => [o.x, o.y, o.vx, o.vy]) };
}

function full(m: MatchState, draws: number): Full {
  return {
    frame: m.frame, state: m.phase, score: [...m.score], draws, sets: [...m.sets], touches: [...m.touches], server: m.server, hitStop: m.hitStop, timer: m.timer, countdownN: m.countdownN,
    trailLen: m.trail.length, ball: { ...m.ball },
    blobs: m.blobs.map(b => ({ ...Object.fromEntries(BLOB_KEYS.map(k => [k, b[k]])), ...b.cos })),
    bots: m.bots.map(o => ({ ...o })), stats: JSON.parse(JSON.stringify(m.stats)), maxDeficit: [...m.maxDeficit], playSeconds: m.playSeconds,
  };
}

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };

/** Plays the bots-vs-bots run from the seeded stream (the match start draws count too) and projects every tick. */
export function playBotsRun(seed = BOTS_SEED, ticks = BOTS_TICKS): BotsRun {
  const c = BOTS_CONFIG;
  const cfg = cfgFrom({ simVersion: 4, mode: c.mode, custom: c.custom, turbo: c.turbo, setsMode: c.setsMode, level: c.level, ballR: c.BALL_R, maxTouches: c.MAX_TOUCHES });
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
  const rng = seededRng(seed);
  let draws = 0;
  const counting = { next: () => { draws++; return rng.next(); } };
  restartMatch(m, cfg, counting);
  const init = full(m, draws);
  const out: Tick[] = [], snaps: Record<string, Full> = {};
  for (let i = 0; i < ticks; i++) {
    stepMatch(m, cfg, [IDLE, IDLE], counting);
    out.push(tick(m, draws));
    if ((i + 1) % 100 === 0) snaps[String(i + 1)] = full(m, draws);
  }
  return { seed, config: c, init, ticks: out, full: snaps };
}
