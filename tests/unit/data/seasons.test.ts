import { describe, expect, it } from 'vitest';
import { activeSeasons, easterSunday, type SeasonId } from '../../../src/data/seasons';

describe('season calendar (local month numbers 1–12)', () => {
  const windows: [SeasonId, number, [number, number], [number, number], [number, number], [number, number]][] = [
    ['newYear', 2026, [12, 30], [12, 31], [1, 2], [1, 3]],
    ['valentine', 2026, [2, 12], [2, 13], [2, 15], [2, 16]],
    ['stPatrick', 2026, [3, 14], [3, 15], [3, 17], [3, 18]],
    ['easter', 2026, [4, 2], [4, 3], [4, 6], [4, 7]],
    ['midsummer', 2026, [6, 19], [6, 20], [6, 24], [6, 25]],
    ['halloween', 2026, [10, 24], [10, 25], [10, 31], [11, 1]],
    ['christmas', 2026, [12, 19], [12, 20], [12, 26], [12, 27]],
    ['winter', 2026, [11, 30], [12, 1], [2, 28], [3, 1]],
  ];
  it.each(windows)('%s includes both edges and excludes adjacent days', (id, y, before, first, last, after) => {
    expect(activeSeasons(y, ...before)).not.toContain(id);
    expect(activeSeasons(y, ...first)).toContain(id);
    expect(activeSeasons(y, ...last)).toContain(id);
    expect(activeSeasons(y, ...after)).not.toContain(id);
  });
  it('keeps New Year and winter active through year rollover', () => {
    expect(activeSeasons(2026, 12, 31)).toEqual(['newYear', 'winter']);
    expect(activeSeasons(2027, 1, 1)).toEqual(['newYear', 'winter']);
    expect(activeSeasons(2027, 1, 2)).toEqual(['newYear', 'winter']);
  });
  it('includes leap day in winter', () => {
    expect(activeSeasons(2028, 2, 29)).toEqual(['winter']);
    expect(activeSeasons(2028, 3, 1)).toEqual([]);
  });
  it.each([[2026, 4, 5], [2027, 3, 28], [2038, 4, 25]])('computes Western Easter in %i', (y, m, d) => {
    expect(easterSunday(y)).toEqual({ m, d });
  });
  it('handles the Easter window across March and April', () => {
    expect(activeSeasons(2024, 3, 28)).not.toContain('easter');
    for (const [m, d] of [[3, 29], [3, 30], [3, 31], [4, 1]]) expect(activeSeasons(2024, m, d)).toContain('easter');
    expect(activeSeasons(2024, 4, 2)).not.toContain('easter');
  });
  it('returns only Halloween on October 31 and preserves overlapping Christmas/winter', () => {
    expect(activeSeasons(2026, 10, 31)).toEqual(['halloween']);
    expect(activeSeasons(2026, 12, 25)).toEqual(['christmas', 'winter']);
  });
});
