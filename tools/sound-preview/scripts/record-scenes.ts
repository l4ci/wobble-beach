import { DIFF } from '../../../src/config/difficulty';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { botControl } from '../../../src/sim/bot';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';

/**
 * Records seeded bot matches with the real simulation and prints every rally as a list of sound events. The page's match
 * scenes are cut from this output, so their rhythm is the rhythm of the game. Run: see the README of this folder.
 */
const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const TICKS_PER_SECOND = 60;
interface Ev { at: number; kind: string; side?: number; smash?: boolean; speed?: number; why?: string; ends?: string }
interface Rally { seed: number; score: string; events: Ev[]; hits: number; smashes: number; walls: number; nets: number; seconds: number; ends?: string }

const rallies: Rally[] = [];
const seeds = Number(process.argv[2] ?? 12);
for (let seed = 1; seed <= seeds; seed++) {
  const cfg = { ...configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 2 }), difficulty: DIFF };
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
  const rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  let events: Ev[] = [], start = 0, over = false;
  for (let tick = 0; tick < 60 * 60 * 20 && !over; tick++) {
    for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng, botControl)) {
      if (!events.length) start = tick;
      const at = Number(((tick - start) / TICKS_PER_SECOND).toFixed(3));
      if (e.kind === 'hit') events.push({ at, kind: 'hit', side: e.idx, smash: e.smash, speed: Number(Math.hypot(m.ball.vx, m.ball.vy).toFixed(1)) });
      else if (e.kind === 'wall' || e.kind === 'net' || e.kind === 'countdownTick' || e.kind === 'serveStart') events.push({ at, kind: e.kind === 'countdownTick' ? 'countdown' : e.kind === 'serveStart' ? 'serve' : e.kind });
      else if (e.kind === 'jump' || e.kind === 'land') events.push({ at, kind: e.kind, side: e.idx });
      else if (e.kind === 'point') {
        events.push({ at, kind: 'point', side: e.winner, why: e.reason, ends: e.ends });
        const n = (k: string): number => events.filter(x => x.kind === k).length;
        rallies.push({ seed, score: m.score.join(':'), events, hits: n('hit'), smashes: events.filter(x => x.smash).length, walls: n('wall'), nets: n('net'), seconds: at, ends: e.ends });
        events = [];
      } else if (e.kind === 'gameOver') over = true;
    }
  }
}
console.log(JSON.stringify(rallies));
