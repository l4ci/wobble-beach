import type { BotPersonalityId } from '../../../../src/config/bot-personality';
import { NET_TOP, NET_X } from '../../../../src/config/constants';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { configFromRules } from '../../../../src/sim/replay';
import { seededRng } from '../../../../src/sim/rng';
import type { InputFrame, MatchConfig } from '../../../../src/sim/types';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
/** A flight over the net that peaks above this y (the top edge of the court is 0, the net top 318) counts as a lob. */
export const LOB_Y = -50;
const TICKS = 10000;

/** What a test can see of a bot's style, measured on side 1 against `opponent` on side 0. */
export interface Style {
  /** Side 1's flights over the net, and the share of them that peaks above LOB_Y. */
  flights: number; lobShare: number;
  /** Mean distance (px) of side 1's wobble to the net while the ball is in play. */
  netDistance: number;
  /** Mean run speed (px per tick) of side 1's wobble while the ball is in play. */
  runSpeed: number;
  /** Mean speed (px per tick) of side 1's wobble while it runs (faster than 1 px per tick). */
  moveSpeed: number;
  /** Side 1's smashes per rally, and per own touch. */
  smashesPerRally: number; smashShare: number;
  /** Side 1's jumps while the ball is on its half and in play, per rally; and its run reversals while the ball comes, per rally. */
  attackJumpsPerRally: number; reversalsPerRally: number;
  /** Side 1's touch-limit faults per rally. */
  ownFaultsPerRally: number;
  /** Rallies played, and side 1's share of their points. */
  rallies: number; pointShare: number;
  /** Per kind of the opponent's ball that crosses to side 1 (`ShotKind`): how many came, and the share side 1 sent back over the net. */
  shots: Record<ShotKind, number>; returnRate: Record<ShotKind, number>;
}

/**
 * The opponent's balls by what a player sees: a `lob` peaks above LOB_Y; a `flat` ball peaks below FLAT_Y; a `short` ball drops past
 * the net's top within SHORT_X of the net. A ball can be of two kinds (a short lob); `all` counts every one.
 */
export type ShotKind = 'lob' | 'flat' | 'short' | 'all';
export const FLAT_Y = 200;
export const SHORT_X = 120;

function config(level: number, opponent: BotPersonalityId, p: BotPersonalityId): MatchConfig {
  return { ...configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level }), personality: [opponent, p] };
}

/**
 * Bot vs bot, `p` on side 1 and `opponent` (default classic) on side 0, `seeds` seeded runs of 10 000 ticks. The score is set back to
 * 0:0 after every point, so each rally starts at a level score and the rubber band never helps or hurts either side.
 */
export function measureStyle(p: BotPersonalityId, level: number, seeds: number, opponent: BotPersonalityId = 'classic'): Style {
  let touches = 0, flights = 0, lobs = 0, speedSum = 0, moveSum = 0, moveN = 0, smashes = 0, distSum = 0, distN = 0, jumps = 0, reversals = 0, rallies = 0, faults = 0;
  const points = [0, 0];
  const kinds = ['lob', 'flat', 'short', 'all'] as const;
  const came = { lob: 0, flat: 0, short: 0, all: 0 }, back = { lob: 0, flat: 0, short: 0, all: 0 };
  for (let seed = 1; seed <= seeds; seed++) {
    const cfg = config(level, opponent, p), rng = seededRng(seed);
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
    // Local rematches retain the scene clock. Cover its reaction phases instead of
    // making every personality comparison depend on one opening-serve phase.
    m.frame = seed - 1;
    restartMatch(m, cfg, rng);
    let apex: number | null = null, over = false, lastDir = 0;   // apex: highest point since side 1's last touch; over: that flight crossed the net
    // The opponent's ball on its way: apex since side 0's last touch, and once over the net, whether it dropped short; settled on the next crossing or point
    let inApex: number | null = null, inbound: { lob: boolean; flat: boolean; short: boolean | null } | null = null;
    const settle = (returned: boolean) => {
      if (!inbound) return;
      for (const k of kinds) if (k === 'all' || inbound[k] === true) { came[k]++; if (returned) back[k]++; }
      inbound = null;
    };
    for (let t = 0; t < TICKS; t++) {
      const mine = m.stats.touches[1], all = m.stats.touches[0] + m.stats.touches[1], faulted = m.stats.faults[1], smashed = m.stats.smashes[1];
      const touches0 = m.stats.touches[0], wasLeft = m.ball.x < NET_X;
      for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng)) {
        if (e.kind === 'point') { settle(e.winner === 1); points[e.winner]!++; rallies++; m.score = [0, 0]; inApex = null; }
        if (e.kind === 'jump' && e.idx === 1 && m.phase === 'play' && m.ball.x > NET_X) jumps++;
      }
      faults += m.stats.faults[1] - faulted; smashes += m.stats.smashes[1] - smashed; touches += m.stats.touches[1] - mine;
      if (m.phase === 'play') {
        const b = m.blobs[1];
        distSum += b.x - NET_X; speedSum += Math.abs(b.vx); distN++;
        if (Math.abs(b.vx) > 1) { moveSum += Math.abs(b.vx); moveN++; }
        const dir = Math.sign(b.vx);
        if (dir !== 0) { if (lastDir !== 0 && dir !== lastDir && !m.bots[1].waiting) reversals++; lastDir = dir; }
      }
      if (apex !== null && (m.stats.touches[0] + m.stats.touches[1] !== all || m.phase !== 'play')) {
        if (over) { flights++; if (apex < LOB_Y) lobs++; }
        apex = null;
      }
      if (m.stats.touches[1] !== mine) { apex = m.ball.y; over = false; }
      if (m.phase === 'play') {
        if (m.stats.touches[0] !== touches0) inApex = m.ball.y;
        if (inApex !== null) inApex = Math.min(inApex, m.ball.y);
        if (wasLeft && m.ball.x >= NET_X && m.ball.lastHitBy === 0 && inApex !== null) { inbound = { lob: inApex < LOB_Y, flat: inApex > FLAT_Y, short: null }; inApex = null; }
        if (inbound && inbound.short === null && m.ball.x >= NET_X && m.ball.y > NET_TOP && m.ball.vy > 0) inbound.short = m.ball.x - NET_X < SHORT_X;
        if (inbound && !wasLeft && m.ball.x < NET_X && m.ball.lastHitBy === 1) settle(true);
      }
      if (apex !== null) { apex = Math.min(apex, m.ball.y); if (m.ball.x < NET_X) over = true; }
    }
  }
  const per = (n: number) => n / Math.max(1, rallies);
  return {
    flights, lobShare: lobs / Math.max(1, flights), netDistance: distSum / Math.max(1, distN), runSpeed: speedSum / Math.max(1, distN), moveSpeed: moveSum / Math.max(1, moveN), smashesPerRally: per(smashes), smashShare: smashes / Math.max(1, touches), attackJumpsPerRally: per(jumps), reversalsPerRally: per(reversals),
    ownFaultsPerRally: per(faults), rallies, pointShare: points[1]! / Math.max(1, points[0]! + points[1]!),
    shots: came, returnRate: { lob: back.lob / Math.max(1, came.lob), flat: back.flat / Math.max(1, came.flat), short: back.short / Math.max(1, came.short), all: back.all / Math.max(1, came.all) },
  };
}
