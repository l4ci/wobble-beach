import { describe, expect, it, vi } from 'vitest';
import { createSeasons, itemSeasons } from '../../../src/app/seasons';
import { activeSeasons, type SeasonId } from '../../../src/data/seasons';

describe('seasons', () => {
  const dec24 = new Date(2026, 11, 24);
  const jul1 = new Date(2026, 6, 1);
  it('takes the calendar seasons from the clock', () => {
    const s = createSeasons({ now: () => dec24, onlineSeasons: () => undefined });
    expect(s.current()).toEqual(activeSeasons(2026, 12, 24));
  });
  it('re-reads the clock only on refresh', () => {
    let now = dec24;
    const s = createSeasons({ now: () => now, onlineSeasons: () => undefined });
    now = jul1;
    expect(s.current()).toEqual(activeSeasons(2026, 12, 24));
    s.refresh();
    expect(s.current()).toEqual(activeSeasons(2026, 7, 1));
  });
  it('a pin overrides the calendar; null pins no season', () => {
    const s = createSeasons({ now: () => dec24, onlineSeasons: () => undefined });
    const [first] = activeSeasons(2026, 12, 24);
    s.pin(first!);
    expect(s.current()).toEqual([first]);
    s.pin(null);
    expect(s.current()).toEqual([]);
  });
  it('the online sky beats the pin and the calendar', () => {
    let online: readonly SeasonId[] | undefined;
    const s = createSeasons({ now: () => dec24, onlineSeasons: () => online });
    const [first] = activeSeasons(2026, 12, 24);
    s.pin(first!);
    online = [];
    expect(s.current()).toBe(online);
    online = undefined;
    expect(s.current()).toEqual([first]);
  });
});

it('uses a fresh local acquisition calendar across rollover, independent of scenery overrides', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 1, 28, 23, 59));
    const sky = createSeasons({ now: () => new Date(), onlineSeasons: () => ['winter'] });
    sky.pin('christmas');
    expect(itemSeasons()).toEqual(['winter']);
    vi.setSystemTime(new Date(2026, 2, 1, 0, 1));
    expect(itemSeasons()).toEqual([]);
    expect(sky.current()).toEqual(['winter']);
    expect(itemSeasons(new Date(2026, 11, 1))).toEqual(['winter']);
  } finally { vi.useRealTimers(); }
});
