import { writeFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { EVENT_PRESETS, weeklyEventAt } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { newMatchState, resetPositions, restartMatch, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchConfig, Side } from '../../../src/sim/types';
import { cfgFrom } from './helpers';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
// Same 20-minute tick ceiling as support/strength.ts; unchanged botControl drives both sides.
const MAX_TICKS = 60 * 60 * 20;
const events = Array.from({ length: 8 }, (_, i) => weeklyEventAt(1767571200000 + i * 604800000));
const cases = EVENT_PRESETS.flatMap(preset => {
  const event = events.find(candidate => candidate.eventId === preset.eventId);
  if (!event) throw new Error(`Missing scheduled preset ${preset.eventId}`);
  return ([0, 1, 2] as const).flatMap(level => [1, 42, 1337].flatMap(seed =>
    ([0, 1] as const).map(serveSide => ({ event, eventId: event.eventId, level, seed, serveSide }))));
});

interface MatrixResult {
  eventId: string;
  level: number;
  seed: number;
  serveSide: Side;
  completed: boolean;
  finite: boolean;
  ticks: number;
  score: [number, number];
  sets: [number, number];
  maxRallyTicks: number;
  longestRallyTouches: number;
}
const results: MatrixResult[] = [];

afterAll(() => {
  const path = process.env.WEEKLY_EVENT_BOT_REPORT;
  if (!path) return;
  const summary = {
    matches: results.length,
    completed: results.filter(row => row.completed).length,
    failed: results.filter(row => !row.completed || !row.finite),
    maxTicks: Math.max(...results.map(row => row.ticks)),
    maxRallyTicks: Math.max(...results.map(row => row.maxRallyTicks)),
    perPreset: EVENT_PRESETS.map(preset => {
      const rows = results.filter(row => row.eventId === preset.eventId);
      return { eventId: preset.eventId, matches: rows.length, completed: rows.filter(row => row.completed).length,
        minTicks: Math.min(...rows.map(row => row.ticks)), maxTicks: Math.max(...rows.map(row => row.ticks)),
        maxRallyTicks: Math.max(...rows.map(row => row.maxRallyTicks)) };
    }),
  };
  writeFileSync(path, JSON.stringify({ scope: 'Automated liveness and finite physics; no manual fun/fairness claim',
    seeds: [1, 42, 1337], levels: [0, 1, 2], initialServeSides: [0, 1], tickHz: 60, maxTicks: MAX_TICKS, summary, results }, null, 2));
});

it.each(cases)('$eventId level=$level seed=$seed initialServe=$serveSide completes with finite physics', ({ event, level, seed, serveSide }) => {
  const cfg: MatchConfig = { ...cfgFrom({ ...eventRuleInputs(event, 'bot'), level }), isBot: [true, true] };
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['A', 'B']);
  const rng = seededRng(seed);
  restartMatch(match, cfg, rng);
  match.server = serveSide;
  resetPositions(match, cfg, rng);
  let ticks = 0, rallyTicks = 0, maxRallyTicks = 0, finite = true;
  while (ticks < MAX_TICKS && match.phase !== 'over') {
    const wasPlaying = match.phase === 'play';
    const emitted = stepMatch(match, cfg, [IDLE, IDLE], rng);
    ticks++;
    if (wasPlaying || match.phase === 'play') rallyTicks++;
    if (emitted.some(event => event.kind === 'point')) {
      maxRallyTicks = Math.max(maxRallyTicks, rallyTicks); rallyTicks = 0;
    }
    finite = [match.ball.x, match.ball.y, match.ball.vx, match.ball.vy,
      ...match.blobs.flatMap(blob => [blob.x, blob.y, blob.vx, blob.vy])].every(Number.isFinite);
    if (!finite) break;
  }
  const result: MatrixResult = {
    eventId: event.eventId, level, seed, serveSide, completed: match.phase === 'over', finite, ticks,
    score: [...match.score], sets: [...match.sets], maxRallyTicks: Math.max(maxRallyTicks, rallyTicks),
    longestRallyTouches: match.stats.longest,
  };
  results.push(result);
  expect(result.finite, JSON.stringify(result)).toBe(true);
  expect(result.completed, JSON.stringify(result)).toBe(true);
}, 10_000);
