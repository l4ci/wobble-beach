import { expect, it } from 'vitest';
import { eventRemaining, eventRemainingShort } from '../../../src/ui/components/weekly-event-entry';
import { loadLang, setLang } from '../../../src/i18n';

it('shows days/hours and minutes near reset with injected time in both languages', async () => {
  await loadLang('en'); setLang('en');
  expect(eventRemaining(2 * 86400000 + 6 * 3600000, 0)).toBe('2 days and 6 hours left');
  expect(eventRemaining(60000, 0)).toBe('1 minute left');
  await loadLang('de'); setLang('de');
  expect(eventRemaining(60000, 0)).toBe('Noch 1 Minute');
});

it('the banner countdown keeps only the largest unit (#1439)', async () => {
  await loadLang('de'); setLang('de');
  expect(eventRemainingShort(6 * 86400000 + 23 * 3600000, 0)).toBe('6 Tage');
  expect(eventRemainingShort(86400000, 0)).toBe('1 Tag');
  expect(eventRemainingShort(5 * 3600000 + 59 * 60000, 0)).toBe('5 Std.');
  expect(eventRemainingShort(60000, 0)).toBe('1 Min.');
  await loadLang('en'); setLang('en');
  expect(eventRemainingShort(2 * 86400000, 0)).toBe('2 days');
});
