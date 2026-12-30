import { describe, expect, it } from 'vitest';
import { QUARTER_IDS, SEASON_IDS, THEME_WEEK_IDS, activeSeasons, seasonLastDay, type ThemeWeekId } from '../../../src/data/seasons';
import { BALL_ITEMS, weekBall } from '../../../src/data/balls';
import { COSMETIC_SETS, cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { setOffer, setSeason } from '../../../src/profile/cosmetic-sets';
import { shopItems } from '../../../src/profile/shop';
import { OPEN_WEEKS, THEME_WEEKS, WEEK_SETS } from '../../../src/data/theme-weeks';

const DAY = 86_400_000;
const dateOf = (t: number): [number, number, number] => { const day = new Date(t); return [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()]; };
/** The holidays and theme weeks of a day, without the long season that always runs (#3143). */
const shortSeasons = (...day: Parameters<typeof activeSeasons>) => activeSeasons(...day).filter(id => !QUARTER_IDS.some(quarter => quarter === id));
/** The holidays and weeks `offset` days after the Monday of a week, with every week open. */
const seasonsAfter = (year: number, id: ThemeWeekId, offset: number) => {
  const [m, d] = THEME_WEEKS[year]![id]!;
  return shortSeasons(...dateOf(Date.UTC(year, m - 1, d) + offset * DAY), THEME_WEEK_IDS);
};

describe('theme week dates (#2950)', () => {
  it('holds the approved dates of 2027', () => {
    expect(THEME_WEEKS[2027]).toEqual({ weekFairy: [4, 19], weekSpace: [5, 17], weekOcean: [7, 19], weekChampions: [8, 16], weekHeroes: [9, 13], weekTime: [11, 8] });
  });
  it('has a date for every open week in 2027 and 2028: the week comes back every year', () => {
    for (const year of [2027, 2028]) for (const id of OPEN_WEEKS) expect(THEME_WEEKS[year]?.[id], `${year} ${id}`).toBeDefined();
    expect(THEME_WEEKS[2028]).toEqual({ weekFairy: [4, 24], weekSpace: [5, 15], weekOcean: [7, 17], weekChampions: [8, 14], weekHeroes: [9, 11], weekTime: [11, 6] });
  });
  describe.each(Object.keys(THEME_WEEKS).map(Number))('%i', year => {
    const dated = THEME_WEEK_IDS.filter(id => THEME_WEEKS[year]![id]);
    it.each(dated)('%s starts on a Monday', id => {
      const [m, d] = THEME_WEEKS[year]![id]!;
      expect(new Date(Date.UTC(year, m - 1, d)).getUTCDay()).toBe(1);
    });
    it.each(dated)('%s runs alone for seven days: no holiday season, no other week', id => {
      for (let offset = 0; offset < 7; offset++) expect(seasonsAfter(year, id, offset), `day ${offset + 1}`).toEqual([id]);
    });
    it.each(dated)('%s is off one day before and one day after', id => {
      expect(seasonsAfter(year, id, -1)).not.toContain(id);
      expect(seasonsAfter(year, id, 7)).not.toContain(id);
    });
    it('has each week on seven days of the year and no more', () => {
      const days = new Map<string, number>();
      for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY)
        for (const id of activeSeasons(...dateOf(t), THEME_WEEK_IDS)) days.set(id, (days.get(id) ?? 0) + 1);
      expect(THEME_WEEK_IDS.map(id => days.get(id))).toEqual(THEME_WEEK_IDS.map(id => dated.includes(id) ? 7 : undefined));
    });
    it('shows nothing in a week that is not complete in the game', () => {
      for (const id of dated.filter(week => !OPEN_WEEKS.includes(week))) {
        const [m, d] = THEME_WEEKS[year]![id]!;
        expect(shortSeasons(year, m, d), id).toEqual([]);
      }
    });
  });
  it('opens Fairy Tale Week: off the day before, on from its Monday to its Sunday, off the day after', () => {
    expect([18, 19, 25, 26].map(d => shortSeasons(2027, 4, d))).toEqual([[], ['weekFairy'], ['weekFairy'], []]);
    expect(seasonLastDay('weekFairy', 2027, 4, 19)).toEqual({ y: 2027, m: 4, d: 25 });
    expect([23, 24, 30].map(d => shortSeasons(2028, 4, d))).toEqual([[], ['weekFairy'], ['weekFairy']]);
    expect(shortSeasons(2028, 5, 1)).toEqual([]);
    expect(activeSeasons(2027, 4, 19)).toEqual(['weekFairy', 'spring']);   // the week first, so the wardrobe opens on it
  });
  it.each([
    ['weekFairy', [4, 19], [4, 24], ['ball:frogking']],
    ['weekSpace', [5, 17], [5, 15], ['ball:comet', 'ball:icecomet']],
    ['weekOcean', [7, 19], [7, 17], ['ball:porthole', 'ball:pearl']],
    ['weekChampions', [8, 16], [8, 14], ['ball:rosette']],
    ['weekHeroes', [9, 13], [9, 11], ['ball:maskedball']],
    ['weekTime', [11, 8], [11, 6], ['ball:pocketwatch']],
  ] as const)('opens %s from its Monday to its Sunday, and its first ball stands for it on the flag and the category', (id, in2027, in2028, balls) => {
    for (const [year, [m, monday]] of [[2027, in2027], [2028, in2028]] as const) {
      expect([-1, 0, 6, 7].map(day => shortSeasons(year, m, monday + day)), `${year}`).toEqual([[], [id], [id], []]);
    }
    expect(BALL_ITEMS.filter(ball => ball.season === id).map(ball => ball.id)).toEqual(balls);
    expect(weekBall(id)?.id).toBe(balls[0]);
  });
  it('gives every open week balls for 110 gold that are on sale only then and are part of no set', () => {
    for (const id of OPEN_WEEKS) {
      const balls = BALL_ITEMS.filter(ball => ball.season === id);
      expect(balls.length, id).toBeGreaterThan(0);
      expect(balls.filter(ball => ball.price !== 110 || ball.rarity !== 'shell'), id).toEqual([]);
      expect(SEASON_IDS.filter(season => shopItems([season]).some(item => item.id === balls[0]!.id)), id).toEqual([id]);
      expect(COSMETIC_SETS.filter(set => balls.some(ball => set.items.includes(ball.id))), id).toEqual([]);
    }
  });
  it('gives every open week at least two sets, and all of them stay on sale all year', () => {
    for (const id of OPEN_WEEKS) {
      const sets = WEEK_SETS[id]!.map(set => cosmeticSetById(set)!);
      expect(sets.length, id).toBeGreaterThan(1);
      for (const set of sets) expect([setSeason(set), setOffer([], set).offered], set.id).toEqual([undefined, true]);
    }
  });
  it('has no weeks in a year without a row', () => {
    expect(THEME_WEEKS[2026]).toBeUndefined();
    expect(shortSeasons(2026, 4, 20, THEME_WEEK_IDS)).toEqual([]);
  });
});
