import { expect, it } from 'vitest';
import { calendarAt, civilDay, dayKey, questCountdown } from '../../../src/profile/quest-calendar';
const units = { day: 'd', hour: 'h', minute: 'm' };
it('uses civil midnight through both DST changes and Monday boundaries', () => {
  const spring = calendarAt(Date.parse('2026-03-28T23:00:00Z'), 'Europe/Berlin');
  expect(spring.nextDaily).toBe(Date.parse('2026-03-29T22:00:00Z'));
  expect(spring.nextWeekly).toBe(spring.nextDaily);
  expect(spring.nextDaily - Date.parse('2026-03-28T23:00:00Z')).toBe(23 * 3600000);
  expect(spring.remainingDates).toBe(1);
  const fall = calendarAt(Date.parse('2026-10-24T22:00:00Z'), 'Europe/Berlin');
  expect(fall.nextDaily).toBe(Date.parse('2026-10-25T23:00:00Z'));
  expect(fall.nextDaily - Date.parse('2026-10-24T22:00:00Z')).toBe(25 * 3600000);
});
it('round trips civil leap days without a host clock', () => { expect(dayKey(civilDay(2024, 2, 29))).toBe('2024-02-29'); });
it('formats days, hours and minutes and keeps the urgent window per period', () => {
  const h = 3600000, m = 60000;
  expect(questCountdown(5 * h + 7 * m, 'daily', units)).toEqual({ text: '5h 7m', urgent: false });
  expect(questCountdown(3 * h, 'daily', units)).toEqual({ text: '3h 0m', urgent: true });
  expect(questCountdown(3 * h + m, 'daily', units).urgent).toBe(false);
  expect(questCountdown(2 * h + 59 * m + 1, 'daily', units).text).toBe('3h 0m');
  expect(questCountdown(30 * h, 'weekly', units)).toEqual({ text: '1d 6h 0m', urgent: false });
  expect(questCountdown(24 * h, 'weekly', units).urgent).toBe(true);
  expect(questCountdown(-5, 'weekly', units)).toEqual({ text: '0m', urgent: true });
});

it.each([
  [59999, '1m'],
  [3600000, '1h 0m'],
  [86400000, '1d 0h 0m'],
  [6 * 86400000 + 10 * 3600000 + 55 * 60000, '6d 10h 55m'],
  [3 * 86400000 + 10 * 3600000 + 55 * 60000, '3d 10h 55m'],
  [55 * 60000, '55m'],
  [86400000 - 1, '1d 0h 0m'],
  [0, '0m'],
])('formats the countdown boundary %i as %s', (ms, text) => {
  expect(questCountdown(ms, 'weekly', units).text).toBe(text);
});

it('uses the supplied localized unit labels without reading the active language', () => {
  expect(questCountdown(3 * 86400000 + 10 * 3600000 + 55 * 60000, 'weekly', { day: 'T', hour: 'Std', minute: 'Min' }).text).toBe('3T 10Std 55Min');
});
