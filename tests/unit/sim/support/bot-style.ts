import type { BotPersonalityId } from '../../../../src/config/bot-personality';
import { BLOB_UP_Y, NET_X } from '../../../../src/config/constants';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { botControl } from '../../../../src/sim/bot';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { configFromRules } from '../../../../src/sim/replay';
import { seededRng } from '../../../../src/sim/rng';
import type { BotPlan, InputFrame, MatchConfig } from '../../../../src/sim/types';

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
  /** Side 1's smashes per rally. */
  smashesPerRally: number;
  /** Side 1's jumps while the ball is on its half and in play, per rally; and its run reversals while the ball comes, per rally. */
  attackJumpsPerRally: number; reversalsPerRally: number;
  /** Side 1's touch-limit faults per rally. */
  ownFaultsPerRally: number;
  /** Rallies played, and side 1's share of their points. */
  rallies: number; pointShare: number;
}

function config(level: number, opponent: BotPersonalityId, p: BotPersonalityId): MatchConfig {
  return { ...configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level }), personality: [opponent, p] };
}

/**
 * Bot vs bot, `p` on side 1 and `opponent` (default classic) on side 0, `seeds` seeded runs of 10 000 ticks. The score is set back to
 * 0:0 after every point, so each rally starts at a level score and the rubber band never helps or hurts either side.
 */
/** A counter script for side 0: always one shot plan, or `hard`: the flat `wall` plan and a jump into every ball that drops into a fixed band above it, so it leaves fast. */
export type Script = BotPlan | 'hard';

export function measureStyle(p: BotPersonalityId, level: number, seeds: number, opponent: BotPersonalityId = 'classic', script?: Script): Style {
  // The scripted opponent on side 0; a script draws nothing extra, so its draws stay those of its personality
  const drive: typeof botControl = (m, idx, cfg, rng) => {
    if (idx === 1 || !script) return botControl(m, idx, cfg, rng);
    if (script !== 'hard') { m.bots[0].plan = script; return botControl(m, idx, cfg, rng); }
    m.bots[0].plan = 'wall';
    const ctl = botControl(m, idx, cfg, rng), b = m.blobs[0], ball = m.ball, by = ball.y - (b.y - BLOB_UP_Y);
    if (ball.x < NET_X && ball.vy > -2 && Math.abs(ball.x - b.x) < 70 && by < -100 && by > -170 && b.onGround) ctl.jump = true;
    return ctl;
  };
  let flights = 0, lobs = 0, speedSum = 0, moveSum = 0, moveN = 0, smashes = 0, distSum = 0, distN = 0, jumps = 0, reversals = 0, rallies = 0, faults = 0;
  const points = [0, 0];
  for (let seed = 1; seed <= seeds; seed++) {
    const cfg = config(level, opponent, p), rng = seededRng(seed);
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
    restartMatch(m, cfg, rng);
    let apex: number | null = null, over = false, lastDir = 0;   // apex: highest point since side 1's last touch; over: that flight crossed the net
    for (let t = 0; t < TICKS; t++) {
      const mine = m.stats.touches[1], all = m.stats.touches[0] + m.stats.touches[1], faulted = m.stats.faults[1], smashed = m.stats.smashes[1];
      for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng, drive)) {
        if (e.kind === 'point') { points[e.winner]!++; rallies++; m.score = [0, 0]; }
        if (e.kind === 'jump' && e.idx === 1 && m.phase === 'play' && m.ball.x > NET_X) jumps++;
      }
      faults += m.stats.faults[1] - faulted; smashes += m.stats.smashes[1] - smashed;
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
      if (apex !== null) { apex = Math.min(apex, m.ball.y); if (m.ball.x < NET_X) over = true; }
    }
  }
  const per = (n: number) => n / Math.max(1, rallies);
  return {
    flights, lobShare: lobs / Math.max(1, flights), netDistance: distSum / Math.max(1, distN), runSpeed: speedSum / Math.max(1, distN), moveSpeed: moveSum / Math.max(1, moveN), smashesPerRally: per(smashes), attackJumpsPerRally: per(jumps), reversalsPerRally: per(reversals),
    ownFaultsPerRally: per(faults), rallies, pointShare: points[1]! / Math.max(1, points[0]! + points[1]!),
  };
}
