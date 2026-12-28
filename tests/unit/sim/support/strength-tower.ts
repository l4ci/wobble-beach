import { BLOB_R_UP, BLOB_UP_Y, GROUND } from '../../../../src/config/constants';
import { ballG } from '../../../../src/sim/ball';
import { botControl, pickPlan } from '../../../../src/sim/bot';
import { hypot } from '../../../../src/sim/math';
import { restartMatch, stepMatch } from '../../../../src/sim/match';
import { MOVES_STANDARD } from '../../../../src/config/moves';
import { MOVES } from '../../../../src/sim/moves';
import { installMoves } from '../../../../src/sim/moves-port';
import { predict } from '../../../../src/sim/predict';
import { seededRng, type Rng } from '../../../../src/sim/rng';
import { netXOf } from '../../../../src/sim/side';
import type { InputFrame, MatchConfig, MatchState, Place, Side } from '../../../../src/sim/types';
import { BOTS, freshState, IDLE, PEOPLE, teamConfig } from './team';

/**
 * Strength of a tower at the net (#3000): scripted people play through the same inputs as a person. Both teams use the head of the
 * Medium bot, which also shares the court; one of them keeps a tower at the net between its own touches.
 */
type Script = (m: MatchState, cfg: MatchConfig, inputs: InputFrame[]) => void;
const MAX_TICKS = 60 * 60 * 15, HEAD = 93;

function scriptedPair(tower: boolean, side: Side, rng: Rng): Script {
  const lo: Place = side, up = (side + 2) as Place, sg = side === 0 ? 1 : -1;   // sg: direction to the opponent
  const flew = [false, false, false, false];
  let rally = -1;
  const go = (m: MatchState, p: Place, x: number, jump: boolean, cfg: MatchConfig): InputFrame => {
    const b = m.blobs[p]!, d = x - b.x, { ball } = m;
    // Spike: press again when the ball reaches the head within the window. The same rule for both teams.
    let press = jump;
    if (!b.onGround && flew[p] && b.mv && !b.mv.spent && b.mv.cool === 0 && b.mv.air >= 8 && (ball.x - b.x) * sg > -45) {
      for (let t = 1; t < 7 && !press; t++) {
        const dx = ball.x + ball.vx * t - b.x - b.vx * t, dy = ball.y + ball.vy * t - (b.y + b.vy * t - BLOB_UP_Y);
        press = hypot(dx, dy) < BLOB_R_UP + cfg.ballR && ball.y + ball.vy * t < cfg.netTop - 25;
      }
    }
    flew[p] = !b.onGround;
    return { ...IDLE, axis: Math.abs(d) < 4 ? 0 : Math.max(-1, Math.min(1, d / 14)), jump, jumpPressed: press };
  };
  /** The bot's head as a person's input. */
  const single = (m: MatchState, p: Place, cfg: MatchConfig): InputFrame => {
    const c = botControl(m, p, { ...cfg, isBot: BOTS }, rng);
    return { ...go(m, p, m.bots[p]!.target, c.jump, cfg), axis: c.left ? -1 : c.right ? 1 : 0, jump: c.jump || c.jumpHold };
  };
  return (m, cfg, inputs) => {
    const { ball } = m, N = netXOf(cfg), L = m.blobs[lo]!, U = m.blobs[up]!;
    if (m.stats.rally !== rally) { rally = m.stats.rally; pickPlan(m, lo, cfg, rng); pickPlan(m, up, cfg, rng); }
    inputs[lo] = single(m, lo, cfg); inputs[up] = single(m, up, cfg);
    if (!tower || (ball.lastHitBy === -1 && m.server === side)) return;
    const p = predict(m, cfg, GROUND - HEAD - HEAD - cfg.ballR + 10), hold = (N - ball.x) * sg < 0 || (N - p.x) * sg <= 20;
    inputs[lo] = go(m, lo, hold ? N - sg * 48 : p.x - sg * (Math.abs(p.x - N) < 90 ? 34 : 24), false, cfg);
    if (!U.tw!.on) {   // climb: over the teammate, then straight up
      const near = Math.abs(U.x - L.x) < 20 && U.onGround;
      inputs[up] = { ...go(m, up, L.x, near && L.onGround, cfg), jump: near };
      return;
    }
    // On top: jump for a ball in reach, block one that comes over the net.
    const bx = ball.x - U.x, by = ball.y - (U.y - BLOB_UP_Y);
    let jump = !hold && ball.vy > -2 && Math.abs(bx) < 70 && by < -40 && by > -200;
    if (hold && ball.vx * sg < -2) {
      const t = (U.x + sg * 40 - ball.x) / ball.vx, y = ball.y + ball.vy * t + ballG(cfg) * t * t / 2;
      if (t > 0 && t < 14 && y < U.y - 95 && y > U.y - 300) jump = true;
    }
    inputs[up] = { ...go(m, up, jump || !U.onGround ? ball.x - sg * 24 : L.x, jump, cfg), jump: jump || (!U.onGround && U.vy < 0) };
  };
}

/**
 * Share of `matches` that the scripted team with a tower wins and the share of play it stood. Sides alternate. The other team is the same
 * script without a tower, or two Medium bots; `tower: false` measures the script alone.
 */
export function towerWins(matches: number, seed0: number, { bots = false, tower = true } = {}): { wins: number; stood: number } {
  installMoves(MOVES);
  const cfgs = ([0, 1] as const).map(side => teamConfig(bots ? [side === 1, side === 0, side === 1, side === 0] : PEOPLE, { moves: MOVES_STANDARD }));
  let wins = 0, stood = 0, play = 0;
  for (let i = 0; i < matches; i++) {
    const side = (i % 2) as Side, cfg = cfgs[side]!, m = freshState(), rng = seededRng(seed0 + i), inputs = [IDLE, IDLE, IDLE, IDLE] as [InputFrame, InputFrame, ...InputFrame[]];
    const teams = ([0, 1] as const).filter(s => !bots || s === side).map(s => scriptedPair(tower && s === side, s, seededRng(90_000 + seed0 + i * 2 + s)));
    restartMatch(m, cfg, rng);
    let winner: Side | undefined;
    for (let t = 0; t < MAX_TICKS && winner === undefined; t++) {
      for (const team of teams) team(m, cfg, inputs);
      for (const e of stepMatch(m, cfg, inputs, rng)) if (e.kind === 'gameOver') winner = e.winner;
      if (m.phase === 'play') { play++; stood += m.blobs[side + 2]!.tw!.on; }
    }
    if (winner === undefined) throw new Error(`match ${seed0 + i} did not end`);
    if (winner === side) wins++;
  }
  return { wins: wins / matches, stood: stood / play };
}
