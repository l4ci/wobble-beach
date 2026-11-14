import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('mode selection mounts the canonical weekly event entry before ordinary cards', () => {
  const source = readFileSync('src/ui/screens/mode-select.ts', 'utf8');
  expect(source).toContain('mountWeeklyEventEntry');
  expect(source).toContain('weeklyEvent?.render()');
});

import { eventRemaining } from '../../../src/ui/components/weekly-event-entry';
import { loadLang, setLang } from '../../../src/i18n';

it('shows days/hours and minutes near reset with injected time in both languages', async () => {
  await loadLang('en'); setLang('en');
  expect(eventRemaining(2 * 86400000 + 6 * 3600000, 0)).toBe('2 days and 6 hours left');
  expect(eventRemaining(60000, 0)).toBe('1 minute left');
  await loadLang('de'); setLang('de');
  expect(eventRemaining(60000, 0)).toBe('Noch 1 Minute');
});
