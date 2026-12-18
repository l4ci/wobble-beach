import { writeFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { EVENT_PRESETS_V3, EVENT_SWITCH_MS, weeklyEventAt } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { newMatchState, resetPositions, restartMatch, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchConfig, Side } from '../../../src/sim/types';
import { cfgFrom } from './helpers';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
// Same 20-minute tick ceiling as support/strength.ts; unchanged botControl drives both sides.
const MAX_TICKS = 60 * 60 * 20;
// The fourteen modes of catalogue version 3 (#2441): one block of fourteen weeks from the switch shows each once.
const events = Array.from({ length: 14 }, (_, i) => weeklyEventAt(EVENT_SWITCH_MS + i * 604800000));
// Size of the matrix (#2643): 14 modes x 3 levels x 3 seeds x 2 serve sides = 252 matches. Measured alone on 2026-12-18 (machine load
// about 16): 7.0 to 7.6 s for the file, about 28 ms a match; 108 matches (the earlier size) would take about 3 s. It stays whole
// because no cell is covered by another: the level changes the bot's play, the seed changes the serve and the bot's draws, and the
// serve side decides who serves into a raised net (Giants, Moon wall) or against a shortened clock (Blitz). Cutting seeds or sides
// would drop a combination no other cell reproduces, to save 3 to 4 s.
const cases = EVENT_PRESETS_V3.flatMap(preset => {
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
  points: number;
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
    perPreset: EVENT_PRESETS_V3.map(preset => {
      const rows = results.filter(row => row.eventId === preset.eventId);
      return { eventId: preset.eventId, matches: rows.length, completed: rows.filter(row => row.completed).length,
        minTicks: Math.min(...rows.map(row => row.ticks)), points: rows.map(row => row.points), maxTicks: Math.max(...rows.map(row => row.ticks)),
        maxRallyTicks: Math.max(...rows.map(row => row.maxRallyTicks)) };
    }),
  };
  writeFileSync(path, JSON.stringify({ scope: 'Automated liveness and finite physics; no manual fun/fairness claim',
    seeds: [1, 42, 1337], levels: [0, 1, 2], initialServeSides: [0, 1], tickHz: 60, maxTicks: MAX_TICKS, summary, results }, null, 2));
});

it('covers fourteen presets, each scheduled in one week of the first block', () => {
  expect(EVENT_PRESETS_V3).toHaveLength(14);
  expect(events.map(event => event.eventId).sort()).toEqual(EVENT_PRESETS_V3.map(preset => preset.eventId).sort());
  expect(cases).toHaveLength(14 * 3 * 3 * 2);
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
    score: [...match.score], points: match.score[0] + match.score[1], sets: [...match.sets], maxRallyTicks: Math.max(maxRallyTicks, rallyTicks),
    longestRallyTouches: match.stats.longest,
  };
  results.push(result);
  expect(result.finite, JSON.stringify(result)).toBe(true);
  expect(result.completed, JSON.stringify(result)).toBe(true);
  // Blitz: the 60 second limit ends the set before anyone reaches 15 points.
  if (event.eventId === 'blitz') expect(Math.max(...result.score), JSON.stringify(result)).toBeLessThan(15);
}, 10_000);
