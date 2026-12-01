import { describe, expect, it } from 'vitest';
import { seasonLastDay } from '../../../src/data/seasons';

describe('seasonLastDay', () => {
  it('ends a window on its last inclusive day', () => {
    expect(seasonLastDay('christmas', 2026, 12, 20)).toEqual({ y: 2026, m: 12, d: 26 });
    expect(seasonLastDay('halloween', 2026, 10, 18)).toEqual({ y: 2026, m: 10, d: 31 });
    expect(seasonLastDay('halloween', 2026, 10, 31)).toEqual({ y: 2026, m: 10, d: 31 });
  });
  it('runs across the year end for New Year and winter', () => {
    expect(seasonLastDay('newYear', 2026, 12, 26)).toEqual({ y: 2027, m: 1, d: 8 });
    expect(seasonLastDay('winter', 2026, 12, 1)).toEqual({ y: 2027, m: 2, d: 28 });
  });
  it('knows leap years and Easter', () => {
    expect(seasonLastDay('winter', 2027, 12, 1)).toEqual({ y: 2028, m: 2, d: 29 });
    // Easter 2026 is April 5; the window runs through Easter Monday.
    expect(seasonLastDay('easter', 2026, 3, 24)).toEqual({ y: 2026, m: 4, d: 6 });
  });
});
