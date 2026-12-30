import { describe, expect, it } from 'vitest';
import { HOLIDAY_IDS, QUARTER_IDS, activeSeasons, easterSunday, seasonLastDay, type SeasonId } from '../../../src/data/seasons';

describe('season calendar (local month numbers 1–12)', () => {
  // #1735: every season lasts at least 14 days and ends on or just after its day.
  const windows: [SeasonId, number, [number, number], [number, number], [number, number], [number, number]][] = [
    ['newYear', 2026, [12, 25], [12, 26], [1, 8], [1, 9]],
    ['valentine', 2026, [1, 31], [2, 1], [2, 14], [2, 15]],
    ['stPatrick', 2026, [3, 3], [3, 4], [3, 17], [3, 18]],
    ['easter', 2026, [3, 23], [3, 24], [4, 6], [4, 7]],
    ['midsummer', 2026, [6, 13], [6, 14], [6, 27], [6, 28]],
    ['halloween', 2026, [10, 17], [10, 18], [10, 31], [11, 1]],
    ['christmas', 2026, [12, 12], [12, 13], [12, 26], [12, 27]],
    ['winter', 2026, [11, 30], [12, 1], [2, 28], [3, 1]],
    ['spring', 2027, [2, 28], [3, 1], [5, 31], [6, 1]],
    ['summer', 2027, [5, 31], [6, 1], [8, 31], [9, 1]],
    ['autumn', 2027, [8, 31], [9, 1], [11, 30], [12, 1]],
  ];
  it.each(windows)('%s includes both edges and excludes adjacent days', (id, y, before, first, last, after) => {
    expect(activeSeasons(y, ...before)).not.toContain(id);
    expect(activeSeasons(y, ...first)).toContain(id);
    expect(activeSeasons(y, ...last)).toContain(id);
    expect(activeSeasons(y, ...after)).not.toContain(id);
  });
  it.each([2024, 2025, 2026, 2027, 2028, 2038])('runs every holiday season at least 14 days in %i', y => {
    const firstDays = new Map<SeasonId, { y: number; m: number; d: number }>();
    for (let t = Date.UTC(y - 1, 11, 1); t <= Date.UTC(y, 11, 31); t += 86_400_000) {
      const day = new Date(t), m = day.getUTCMonth() + 1, d = day.getUTCDate(), yy = day.getUTCFullYear();
      for (const id of activeSeasons(yy, m, d)) if (yy === y && !activeSeasons(...prev(yy, m, d)).includes(id) && !firstDays.has(id)) firstDays.set(id, { y: yy, m, d });
    }
    for (const id of HOLIDAY_IDS) {
      const first = firstDays.get(id) ?? { y, m: 1, d: 1 };
      const last = seasonLastDay(id, first.y, first.m, first.d);
      expect(Math.round((Date.UTC(last.y, last.m - 1, last.d) - Date.UTC(first.y, first.m - 1, first.d)) / 86_400_000) + 1, id).toBeGreaterThanOrEqual(14);
    }
  });
  it('runs exactly one of winter, spring, summer and autumn on every day, after everything else (#3143)', () => {
    for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2029, 0, 1); t += 86_400_000) {
      const day = new Date(t), seasons = activeSeasons(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
      expect(seasons.filter(id => id === 'winter' || QUARTER_IDS.some(quarter => quarter === id)), day.toISOString()).toEqual(seasons.slice(-1));
    }
  });
  it('keeps New Year and winter active through year rollover', () => {
    expect(activeSeasons(2026, 12, 31)).toEqual(['newYear', 'winter']);
    expect(activeSeasons(2027, 1, 1)).toEqual(['newYear', 'winter']);
    expect(activeSeasons(2027, 1, 8)).toEqual(['newYear', 'winter']);
  });
  it('includes leap day in winter', () => {
    expect(activeSeasons(2028, 2, 29)).toEqual(['winter']);
    expect(activeSeasons(2028, 3, 1)).toEqual(['spring']);
  });
  it.each([[2026, 4, 5], [2027, 3, 28], [2038, 4, 25]])('computes Western Easter in %i', (y, m, d) => {
    expect(easterSunday(y)).toEqual({ m, d });
  });
  it('runs Easter for the 14 days up to Easter Monday, across March and April', () => {
    // Easter 2024 is March 31: the window is March 19 to April 1.
    expect(activeSeasons(2024, 3, 18)).not.toContain('easter');
    for (const [m, d] of [[3, 19], [3, 31], [4, 1]]) expect(activeSeasons(2024, m, d)).toContain('easter');
    expect(activeSeasons(2024, 4, 2)).not.toContain('easter');
    // Easter 2038 is April 25, the latest date: the window is April 13 to 26.
    expect(activeSeasons(2038, 4, 12)).not.toContain('easter');
    expect(activeSeasons(2038, 4, 13)).toContain('easter');
    expect(activeSeasons(2038, 4, 26)).toContain('easter');
    expect(activeSeasons(2038, 4, 27)).not.toContain('easter');
  });
  // #1735: overlapping seasons are all active; the later-starting one comes first, so it wins the scene
  // (`resolveSceneryType` takes the first season that swaps a type).
  it('lists overlapping seasons with the later-starting one first', () => {
    expect(activeSeasons(2026, 10, 31)).toEqual(['halloween', 'autumn']);
    expect(activeSeasons(2026, 12, 25)).toEqual(['christmas', 'winter']);
    expect(activeSeasons(2026, 12, 26)).toEqual(['newYear', 'christmas', 'winter']);
    expect(activeSeasons(2027, 2, 10)).toEqual(['valentine', 'winter']);
    // Easter 2027 is March 28: its window starts March 16, after St Patrick's (March 4).
    expect(activeSeasons(2027, 3, 17)).toEqual(['easter', 'stPatrick', 'spring']);
  });
});

function prev(y: number, m: number, d: number): [number, number, number] {
  const t = new Date(Date.UTC(y, m - 1, d) - 86_400_000);
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
}
