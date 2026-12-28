import { describe, expect, it } from 'vitest';
import { seasonRemainingMs } from '../../../src/app/seasons';

const H = 3_600_000;
describe('seasonRemainingMs', () => {
  it('counts a theme week down to the end of its Sunday, and nothing before or after it (#2950)', () => {
    expect(seasonRemainingMs('weekFairy', new Date(2027, 3, 18, 23, 59))).toBeUndefined();
    expect(seasonRemainingMs('weekFairy', new Date(2027, 3, 19))).toBe(7 * 24 * H);
    expect(seasonRemainingMs('weekFairy', new Date(2027, 3, 25, 12))).toBe(12 * H);
    expect(seasonRemainingMs('weekFairy', new Date(2027, 3, 26))).toBeUndefined();
  });
  it('counts to local midnight after the last day of the season', () => {
    expect(seasonRemainingMs('christmas', new Date(2026, 11, 26, 12, 0, 0))).toBe(12 * H);
    expect(seasonRemainingMs('christmas', new Date(2026, 11, 25, 0, 0, 0))).toBe(48 * H);
  });
  it('winter runs to the end of February, across the year end', () => {
    expect(seasonRemainingMs('winter', new Date(2027, 1, 28, 18, 0, 0))).toBe(6 * H);
  });
  it('is undefined for a season that is not active', () => {
    expect(seasonRemainingMs('halloween', new Date(2026, 6, 1))).toBeUndefined();
    expect(seasonRemainingMs('christmas', new Date(2026, 11, 27))).toBeUndefined();
  });
});
