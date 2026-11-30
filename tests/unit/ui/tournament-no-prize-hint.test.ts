import { describe, expect, it } from 'vitest';
import { CUSTOM_CHOICES, PRIZE_MIN_POINTS, podiumCounts } from '../../../src/config/rules';
import { noPrizeHint } from '../../../src/ui/screens/tournament-setup';

// #1667 D2: the setup's hint reads the podium rule itself, so the hint and the payout cannot drift apart.
describe('noPrizeHint', () => {
  const points = [...new Set([...CUSTOM_CHOICES.points, PRIZE_MIN_POINTS - 1, PRIZE_MIN_POINTS, 0, 99])];
  it.each(points.flatMap(p => [true, false].map(on => ({ on, points: p }))))('Custom on=$on, $points points: shown exactly when podiumCounts is false', custom => {
    expect(noPrizeHint(custom) !== null).toBe(!podiumCounts(custom));
  });

  it('shows below 15 points with Custom on, not at 15 or more, not with Standard', () => {
    expect(noPrizeHint({ on: true, points: 10 })).toMatch(/15/);
    expect(noPrizeHint({ on: true, points: 15 })).toBeNull();
    expect(noPrizeHint({ on: false, points: 5 })).toBeNull();
  });
});

describe('podiumCounts (#1667 D1)', () => {
  it.each([
    [{ on: false, points: 5 }, true],
    [{ on: false, points: 15 }, true],
    [{ on: true, points: 5 }, false],
    [{ on: true, points: 10 }, false],
    [{ on: true, points: 14 }, false],
    [{ on: true, points: 15 }, true],
    [{ on: true, points: 21 }, true],
    [{ on: true, points: 25 }, true],
  ] as const)('%o counts: %s', (custom, counts) => {
    expect(podiumCounts(custom)).toBe(counts);
  });
});
