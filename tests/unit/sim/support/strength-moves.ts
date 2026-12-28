import { expect, it } from 'vitest';
import { DIFF } from '../../../../src/config/difficulty';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../../src/sim/match';
import { MOVES_STANDARD } from '../../../../src/config/moves';
import { MOVES } from '../../../../src/sim/moves';
import type { MovesSim } from '../../../../src/sim/moves-port';
import { seededRng } from '../../../../src/sim/rng';
import type { InputFrame, MatchConfig, Side } from '../../../../src/sim/types';
import { cfgFrom } from '../helpers';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const MATCHES = 2000, MAX_TICKS = 60 * 60 * 20;

/** One seeded match of two equal bots; only the bot on `side` uses the moves. Returns whether it wins and counts its moves in `used`. */
function playMatch(level: number, seed: number, side: Side, used: Record<string, number>): boolean {
  const base = cfgFrom({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level });
  // Seen as a person who presses nothing, the other bot runs and jumps as always and never asks for a move.
  const standard = MOVES.of(MOVES_STANDARD), plain: MatchConfig = { ...base, moves: standard, isBot: [false, false] };
  const moves: MovesSim = { ...standard, control: (m, idx, cfg, ctl, input, rng, out) => standard.control(m, idx, idx === side ? cfg : plain, ctl, input, rng, out) };
  const cfg: MatchConfig = { ...base, moves };
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']), rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  for (let f = 0; f < MAX_TICKS; f++) for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng)) {
    if (e.kind === 'move') used[e.move] = (used[e.move] ?? 0) + 1;
    if (e.kind === 'gameOver') return e.winner === side;
  }
  throw new Error(`match ${seed} did not end`);
}

/** #2982: a bot with the playtest moves stays as strong as the same bot without them. Opt-in like `strengthTest` (AGENTS.md, Bot rule). */
export function movesStrengthTest(level: number): void {
  const name = DIFF[level]!.name;
  it.skipIf(process.env.BOT_STRENGTH !== '1')(`${name} with the moves wins 45 to 55 % of the seeded matches`, () => {
    const used: Record<string, number> = {};
    let wins = 0;
    for (let i = 0; i < MATCHES; i++) if (playMatch(level, 1000 + i, (i % 2) as Side, used)) wins++;
    console.log(`strength ${name} with moves: ${(wins / MATCHES * 100).toFixed(2)} % over ${MATCHES} matches; per match ${Object.entries(used).map(([k, n]) => `${k} ${(n / MATCHES).toFixed(1)}`).join(', ')}`);
    expect(wins / MATCHES).toBeGreaterThanOrEqual(0.45);
    expect(wins / MATCHES).toBeLessThanOrEqual(0.55);
    for (const move of ['spike', 'dive', 'soft']) expect(used[move] ?? 0, `${move} is used`).toBeGreaterThan(0);
  }, 600_000);
}
