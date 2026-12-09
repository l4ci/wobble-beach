import { expect, it } from 'vitest';
import { BOT_PERSONALITIES, type BotPersonalityId } from '../../../src/config/bot-personality';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { botControl, pickPlan } from '../../../src/sim/bot';
import { newMatchState, resetPositions, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const PERSONALITIES = Object.keys(BOT_PERSONALITIES) as BotPersonalityId[];
const LEVELS = [0, 1, 2] as const;
const SEEDS = 10, SERVES_PER_RUN = 5;

interface ServeReport { personality: BotPersonalityId; level: number; serves: number; untouchedLosses: number; bySide: [number, number] }

/** Both bots use the personality under test. Each seed starts once on either side,
 * then plays five points, including the idle celebration and the following serve.
 * Resetting the score keeps the sample independent of rubber banding and set ends.
 */
function measureServes(personality: BotPersonalityId, level: number, simVersion?: number): ServeReport {
  const report: ServeReport = { personality, level, serves: 0, untouchedLosses: 0, bySide: [0, 0] };
  const cfg = configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level, personality: [personality, personality], simVersion });
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const firstServer of [0, 1] as const) {
      const rng = seededRng(seed);
      const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
      restartMatch(m, cfg, rng);
      m.server = firstServer;
      resetPositions(m, cfg, rng);
      let server: Side = firstServer, touched = false, points = 0;
      for (let tick = 0; tick < 30_000 && points < SERVES_PER_RUN; tick++) {
        if (m.phase === 'serve') server = m.server;
        for (const event of stepMatch(m, cfg, [IDLE, IDLE], rng)) {
          if (event.kind === 'hit' && event.idx === server) touched = true;
          if (event.kind === 'point') {
            report.serves++;
            report.bySide[server]++;
            if (event.winner !== server && !touched) report.untouchedLosses++;
            points++;
            touched = false;
            m.score = [0, 0];
          }
        }
      }
      expect(points, `${personality}/${level}, seed ${seed}, side ${firstServer}: sample completed`).toBe(SERVES_PER_RUN);
    }
  }
  return report;
}

it('every personality at every level touches its own serve before losing the point (#2158)', () => {
  const report = PERSONALITIES.flatMap(personality => LEVELS.map(level => measureServes(personality, level)));
  console.table(report.map(row => ({ ...row, bySide: row.bySide.join('/') })));
  for (const row of report) expect(row.serves).toBe(SEEDS * 2 * SERVES_PER_RUN);
  expect(report.filter(row => row.untouchedLosses !== 0), 'personalities that leave their own serve').toEqual([]);
}, 120_000);

it('version-5 recordings retain the measured serve behaviour', () => {
  const report = PERSONALITIES.flatMap(personality => LEVELS.map(level => measureServes(personality, level, 5)));
  console.table(report.map(row => ({ ...row, bySide: row.bySide.join('/') })));
  expect(report.map(row => row.untouchedLosses)).toEqual([
    10, 0, 0, // classic
    5, 0, 0, // wall
    0, 0, 0, // smasher
    40, 76, 76, // lobber
    4, 3, 0, // trickster
    11, 0, 0, // sprinter
  ]);
}, 120_000);

it('keeps shot-plan draws and controls outside the untouched own serve identical to version 5', () => {
  for (const personality of PERSONALITIES) {
    for (const level of LEVELS) {
      const cfg = configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level, personality: [personality, personality] });
      const previous = { ...cfg, simVersion: 5 };
      const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
      const rng = seededRng(2158);
      restartMatch(m, cfg, rng);
      let rallySamples = 0;
      for (let tick = 0; tick < 3000; tick++) {
        if (tick % 7 === 0) {
          for (const idx of [0, 1] as const) {
            const old = structuredClone(m), current = structuredClone(m);
            const oldRng = seededRng(rng.state()), currentRng = seededRng(rng.state());
            pickPlan(old, idx, previous, oldRng);
            pickPlan(current, idx, cfg, currentRng);
            expect(current.bots[idx].plan).toBe(old.bots[idx].plan);
            if (m.ball.lastHitBy === -1 && m.server === idx && (m.phase === 'serve' || m.phase === 'play')) continue;
            expect(botControl(current, idx, cfg, currentRng)).toEqual(botControl(old, idx, previous, oldRng));
            expect(current).toEqual(old);
            expect(currentRng.state()).toBe(oldRng.state());
            if (m.phase === 'play' && m.ball.lastHitBy !== -1) rallySamples++;
          }
        }
        stepMatch(m, cfg, [IDLE, IDLE], rng);
      }
      expect(rallySamples, `${personality}/${level}: sampled live rallies`).toBeGreaterThan(0);
    }
  }
}, 120_000);
