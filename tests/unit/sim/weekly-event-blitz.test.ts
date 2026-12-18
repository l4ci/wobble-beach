/**
 * Blitz (#2441) ends its one set on a 60 second clock. The rule is the time limit's (#1695, AC-2b): the leader wins the set when the
 * time is over; at a tie the next point wins. The rally in flight finishes first, and the clock only runs during a rally.
 */
import { describe, expect, it } from 'vitest';
import { EVENT_SWITCH_MS, weeklyEventAt } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { MatchConfig, MatchState } from '../../../src/sim/types';
import { IDLE, fresh, score } from './modifier-support';
import { cfgFrom } from './helpers';

const event = Array.from({ length: 14 }, (_, i) => weeklyEventAt(EVENT_SWITCH_MS + i * 604800000)).find(e => e.eventId === 'blitz')!;
const cfg: MatchConfig = cfgFrom(eventRuleInputs(event, 'bot'));
const LIMIT = 60 * 60;
const clock = (m: MatchState): number => (m as unknown as { clock: number }).clock;
const setClock = (m: MatchState, ticks: number): void => { (m as unknown as { clock: number }).clock = ticks; };
const over = (events: ReturnType<typeof score>): boolean => events.some(e => e.kind === 'gameOver');

describe('Blitz time end (#2441)', () => {
  it('is one set with a 60 second clock and a 15 point target', () => {
    expect([cfg.timeLimit, cfg.sets, cfg.targetScore]).toEqual([LIMIT, 1, 15]);
  });

  it('when the clock runs out at a tie, the rally in flight does not end the set by itself: the next point does', () => {
    const m = fresh();
    m.score = [7, 7]; setClock(m, LIMIT);
    // The point that ends the rally after time-up lifts one side ahead by one: that side wins the set.
    expect(over(score(m, 0, cfg))).toBe(true);
    expect(m.setScores).toEqual([[8, 7]]);
    expect(m.sets).toEqual([1, 0]);
  });

  it('when time is up and the rally point levels the score, play goes on and the next point wins, for either side', () => {
    for (const next of [0, 1] as const) {
      const m = fresh();
      m.score = [7, 6]; setClock(m, LIMIT);
      expect(over(score(m, 1, cfg))).toBe(false);   // 7-7, level: no winner
      expect(m.phase).toBe('point');
      expect(m.sets).toEqual([0, 0]);
      expect(over(score(m, next, cfg))).toBe(true);
      expect(m.sets[next]).toBe(1);
    }
  });

  it('a clock that stops one tick short ends nothing: the points target still applies', () => {
    const m = fresh();
    m.score = [7, 7]; setClock(m, LIMIT - 1);
    expect(over(score(m, 0, cfg))).toBe(false);
  });

  it('the clock reaches the limit by play ticks and stops between rallies, so a tie stays open through the pause', () => {
    const m = fresh(), rng = seededRng(1);
    Object.assign(m.ball, { x: 200, y: 100, vx: 0, vy: 0 });
    m.score = [4, 4]; setClock(m, LIMIT - 1);
    stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(clock(m)).toBe(LIMIT);
    m.phase = 'point'; m.timer = 100;
    for (let i = 0; i < 20; i++) stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(clock(m)).toBe(LIMIT);
    expect(m.sets).toEqual([0, 0]);
  });
});
