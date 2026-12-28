import { describe, expect, it } from 'vitest';
import { THEME_WEEK_IDS, activeSeasons, type ThemeWeekId } from '../../../src/data/seasons';
import { OPEN_WEEKS, THEME_WEEKS } from '../../../src/data/theme-weeks';

const DAY = 86_400_000;
const dateOf = (t: number): [number, number, number] => { const day = new Date(t); return [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()]; };
/** The seasons `offset` days after the Monday of a week, with every week open. */
const seasonsAfter = (year: number, id: ThemeWeekId, offset: number) => {
  const [m, d] = THEME_WEEKS[year]![id];
  return activeSeasons(...dateOf(Date.UTC(year, m - 1, d) + offset * DAY), THEME_WEEK_IDS);
};

describe('theme week dates (#2950)', () => {
  it('holds the approved dates of 2027', () => {
    expect(THEME_WEEKS[2027]).toEqual({ weekFairy: [4, 19], weekSpace: [5, 17], weekOcean: [7, 19], weekChampions: [8, 16], weekHeroes: [9, 13], weekTime: [11, 8] });
  });
  describe.each(Object.keys(THEME_WEEKS).map(Number))('%i', year => {
    it.each(THEME_WEEK_IDS)('%s starts on a Monday', id => {
      const [m, d] = THEME_WEEKS[year]![id];
      expect(new Date(Date.UTC(year, m - 1, d)).getUTCDay()).toBe(1);
    });
    it.each(THEME_WEEK_IDS)('%s runs alone for seven days: no holiday season, no other week', id => {
      for (let offset = 0; offset < 7; offset++) expect(seasonsAfter(year, id, offset), `day ${offset + 1}`).toEqual([id]);
    });
    it.each(THEME_WEEK_IDS)('%s is off one day before and one day after', id => {
      expect(seasonsAfter(year, id, -1)).not.toContain(id);
      expect(seasonsAfter(year, id, 7)).not.toContain(id);
    });
    it('has each week on seven days of the year and no more', () => {
      const days = new Map<string, number>();
      for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY)
        for (const id of activeSeasons(...dateOf(t), THEME_WEEK_IDS)) days.set(id, (days.get(id) ?? 0) + 1);
      expect(THEME_WEEK_IDS.map(id => days.get(id))).toEqual(THEME_WEEK_IDS.map(() => 7));
    });
    it('shows nothing in a week that is not complete in the game', () => {
      for (const id of THEME_WEEK_IDS.filter(week => !OPEN_WEEKS.includes(week))) {
        const [m, d] = THEME_WEEKS[year]![id];
        expect(activeSeasons(year, m, d), id).toEqual([]);
      }
    });
  });
  it('has no weeks in a year without a row', () => {
    expect(THEME_WEEKS[2026]).toBeUndefined();
    expect(activeSeasons(2026, 4, 20, THEME_WEEK_IDS)).toEqual([]);
  });
});
