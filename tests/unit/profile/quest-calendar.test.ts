import { expect, it } from 'vitest';
import { calendarAt, civilDay, dayKey, questCountdown } from '../../../src/profile/quest-calendar';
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
it('formats a countdown as hh:mm and marks the urgent window per period', () => {
  const h = 3600000, m = 60000;
  expect(questCountdown(5 * h + 7 * m, 'daily')).toEqual({ text: '05:07', urgent: false });
  expect(questCountdown(3 * h, 'daily')).toEqual({ text: '03:00', urgent: true });
  expect(questCountdown(3 * h + m, 'daily').urgent).toBe(false);
  expect(questCountdown(2 * h + 59 * m + 1, 'daily').text).toBe('03:00');
  expect(questCountdown(30 * h, 'weekly')).toEqual({ text: '30:00', urgent: false });
  expect(questCountdown(24 * h, 'weekly').urgent).toBe(true);
  expect(questCountdown(-5, 'weekly')).toEqual({ text: '00:00', urgent: true });
});
