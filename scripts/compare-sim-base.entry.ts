import { CUSTOM_DEFAULT, type GameMode } from '../src/config/rules';
import { checksumMatch, FNV_OFFSET, mix } from '../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../src/sim/match';
import { MOVES } from '../src/sim/moves';
import { installMoves } from '../src/sim/moves-port';
import { configFromRules } from '../src/sim/replay';
import { seededRng } from '../src/sim/rng';
import type { InputFrame, MatchConfig } from '../src/sim/types';

/** Plays the seeded two-player matches `from`..`to` and prints one hash over the checksum and the events of every tick and the final states. Run by `compare-sim-base.mjs`. */
const MAX_TICKS = 9000, MODES: readonly GameMode[] = ['bots', 'bot', '2p'];
installMoves(MOVES);

let hash = FNV_OFFSET, ticks = 0, finished = 0;
const text = (v: unknown): void => { for (const c of JSON.stringify(v)) hash = mix(hash, c.charCodeAt(0)); };

function config(seed: number): MatchConfig {
  const cfg = configFromRules({
    mode: MODES[seed % 3]!, custom: { ...CUSTOM_DEFAULT }, turbo: seed % 5 === 0, setsMode: seed % 2 ? 1 : 3, level: seed % 3,
    ...(seed % 2 ? { moves: 1 } : {}), ...(seed % 7 === 0 ? { simVersion: 4 + seed % 3 } : {}),
  });
  return seed % 4 === 1 ? { ...cfg, catchUp: true, speedUp: true, blobK: 1.3, netTop: 290, bounceK: 1.1, timeLimit: 3000 } : cfg;
}

const [from, to] = process.argv.slice(2).map(Number) as [number, number];
for (let seed = from; seed < to; seed++) {
  const cfg = config(seed), rng = seededRng(seed + 1000), hand = seededRng(seed + 1);
  const m = newMatchState([['a', 'b'], ['c', 'd']], ['A', 'B']);
  restartMatch(m, cfg, rng);
  const frame = (): InputFrame => {
    const jumpPressed = hand.next() < 0.08;
    return {
      left: false, right: false, axis: Math.round((hand.next() * 2 - 1) * 1024) / 1024, jump: jumpPressed || hand.next() < 0.1, jumpPressed,
      dragX: hand.next() < 0.1 ? Math.round(hand.next() * 800) : null, ...(hand.next() < 0.1 && { crouch: true }), ...(hand.next() < 0.03 && { dive: true }),
    };
  };
  for (let over = false, t = 0; !over && t < MAX_TICKS; t++, ticks++) {
    for (const e of stepMatch(m, cfg, [frame(), frame()], rng)) { text(e); over ||= e.kind === 'gameOver'; }
    hash = mix(hash, checksumMatch(m));
    if (over) finished++;
  }
  text(m);
}
console.log(JSON.stringify({ ticks, finished, hash: (hash >>> 0).toString(16) }));
