import { expect, it } from 'vitest';
import { calendarAt, civilDay, dayKey } from '../../../src/profile/quest-calendar';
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
