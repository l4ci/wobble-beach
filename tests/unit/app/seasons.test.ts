import { describe, expect, it, vi } from 'vitest';
import { createMatchDay, createSeasons, itemSeasons } from '../../../src/app/seasons';
import { activeSeasons, type SeasonId } from '../../../src/data/seasons';

describe('seasons', () => {
  const dec24 = new Date(2026, 11, 24);
  const jul1 = new Date(2026, 6, 1);
  it('takes the calendar seasons from the clock', () => {
    const s = createSeasons({ now: () => dec24, matchSeasons: () => undefined });
    expect(s.current()).toEqual(activeSeasons(2026, 12, 24));
  });
  it('re-reads the clock only on refresh', () => {
    let now = dec24;
    const s = createSeasons({ now: () => now, matchSeasons: () => undefined });
    now = jul1;
    expect(s.current()).toEqual(activeSeasons(2026, 12, 24));
    s.refresh();
    expect(s.current()).toEqual([]);   // summer is no season of a match (#3143)
  });
  it('a pin overrides the calendar; null pins no season', () => {
    const s = createSeasons({ now: () => dec24, matchSeasons: () => undefined });
    const [first] = activeSeasons(2026, 12, 24);
    s.pin(first!);
    expect(s.current()).toEqual([first]);
    s.pin(null);
    expect(s.current()).toEqual([]);
  });
  it('the online sky beats the pin and the calendar', () => {
    let online: readonly SeasonId[] | undefined;
    const s = createSeasons({ now: () => dec24, matchSeasons: () => online });
    const [first] = activeSeasons(2026, 12, 24);
    s.pin(first!);
    online = [];
    expect(s.current()).toBe(online);
    online = undefined;
    expect(s.current()).toEqual([first]);
  });
});

describe('spring, summer and autumn stay out of matches (#3143)', () => {
  it.each([['spring', new Date(2027, 2, 1)], ['summer', new Date(2027, 6, 6)], ['autumn', new Date(2027, 10, 30)]] as const)('%s: on sale, but not a season of a match, a host or a pin', (id, day) => {
    const s = createSeasons({ now: () => day, matchSeasons: () => undefined });
    expect(itemSeasons(day)).toEqual([id]);
    expect([s.current(), s.local()]).toEqual([[], []]);
    s.refresh(); expect(s.current()).toEqual([]);
    s.pin(id); expect([s.current(), s.local()]).toEqual([[], []]);
  });
  it('keeps the holiday and the theme week that run at the same time', () => {
    const on = (m: number, d: number) => createSeasons({ now: () => new Date(2027, m - 1, d), matchSeasons: () => undefined }).local();
    expect([on(10, 20), on(5, 17), on(12, 24)]).toEqual([['halloween'], ['weekSpace'], ['christmas', 'winter']]);
  });
});

describe('the day of a new match (#2950)', () => {
  const fixture = (start: Date) => {
    const state = { now: start, online: undefined as readonly SeasonId[] | undefined };
    const seasons = createSeasons({ now: () => state.now, matchSeasons: () => state.online });
    return { state, seasons, day: createMatchDay(seasons) };
  };
  it.each([
    ['start', new Date(2027, 3, 18, 23, 59), new Date(2027, 3, 19, 0, 1), [], ['weekFairy']],
    ['end', new Date(2027, 3, 25, 23, 59), new Date(2027, 3, 26, 0, 1), ['weekFairy'], []],
  ] as const)('a game open over the %s of a week changes scenery and bots only when a match begins', (_name, before, after, first, then) => {
    const { state, seasons, day } = fixture(before), sets = day.sets();
    expect(seasons.current()).toEqual(first); expect(sets.length > 0).toBe(first.length > 0);
    state.now = after;
    expect(seasons.current()).toEqual(first); expect(day.sets()).toBe(sets);
    day.begin();
    expect(seasons.current()).toEqual(then); expect(day.sets().length > 0).toBe(then.length > 0);
  });
  it('keeps the sets between read-ahead and draw, also when a set of another match refreshes the scenery', () => {
    const { state, seasons, day } = fixture(new Date(2027, 3, 18, 23, 59));
    day.begin(); state.now = new Date(2027, 3, 19, 0, 1); seasons.refresh();
    expect(seasons.current()).toEqual(['weekFairy']); expect(day.sets()).toEqual([]);
  });
  it('gives an online host the seasons of now, not those of the running match, and changes nothing', () => {
    const { state, seasons } = fixture(new Date(2027, 3, 18, 23, 59));
    state.online = ['winter']; state.now = new Date(2027, 3, 19, 0, 1);
    expect(seasons.local()).toEqual(['weekFairy']); expect(seasons.current()).toEqual(['winter']);
    state.online = undefined;
    expect(seasons.current()).toEqual([]);
    seasons.pin('halloween'); expect(seasons.local()).toEqual(['halloween']);
  });
});

it('uses a fresh local acquisition calendar across rollover, independent of scenery overrides', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 1, 28, 23, 59));
    const sky = createSeasons({ now: () => new Date(), matchSeasons: () => ['winter'] });
    sky.pin('christmas');
    expect(itemSeasons()).toEqual(['winter']);
    vi.setSystemTime(new Date(2026, 2, 1, 0, 1));
    expect(itemSeasons()).toEqual(['spring']);
    expect(sky.current()).toEqual(['winter']);
    expect(itemSeasons(new Date(2026, 11, 1))).toEqual(['winter']);
  } finally { vi.useRealTimers(); }
});
