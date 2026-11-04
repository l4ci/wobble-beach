import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { checksumMatch } from '../../src/sim/checksum';
import { newMatchState, stepMatch } from '../../src/sim/match';
import { configFromRules } from '../../src/sim/replay';
import { seededRng } from '../../src/sim/rng';
import { IDLE_FRAME } from '../../src/net/lockstep';

/** Seed before the first tick, then use real point/set transitions; shared by Node and browser. */
export function setBreakProfile(speed: number) {
  const cfg = configFromRules({ mode: '2p', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT, on: true, sets: 3, points: 5, speed } });
  const m = newMatchState([['orange', 'white'], ['blue', 'white']], ['Alex', 'Bea']), rng = seededRng(287);
  m.phase = 'play'; m.score = [4, 0]; Object.assign(m.ball, { x: 500, y: 599, vx: 0, vy: 5 });
  const sums: number[] = [], events: string[] = [];
  const step = () => {
    for (const e of stepMatch(m, cfg, [IDLE_FRAME, IDLE_FRAME], rng)) if (e.kind === 'setEnd' || e.kind === 'nextSet') events.push(`${m.frame}:${JSON.stringify(e)}`);
    sums.push(checksumMatch(m));
  };
  step(); const initial = m.timer;
  for (let n = 0; n < 30; n++) step();
  m.phase = 'paused'; const beforePause = m.timer;
  for (let n = 0; n < 120; n++) step();
  const afterPause = m.timer; m.phase = 'setend';
  for (let n = 0; n < initial; n++) step();
  return { initial, beforePause, afterPause, events, sums, score: m.score, history: m.setScores, phase: m.phase };
}
