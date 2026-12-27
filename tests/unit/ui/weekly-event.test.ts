import { expect, it } from 'vitest';
import { eventEnds, eventRemaining, eventRemainingShort, eventTimeLeft } from '../../../src/ui/components/weekly-event-entry';
import { EVENT_PRESETS_V3 } from '@wobble/shared/protocol';
import { loadLang, setLang, t } from '../../../src/i18n';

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

/** 2 days 5 hours, 7 hours 37 minutes, 37 minutes: the three lengths of the short time (#2989). */
const SHORT_TIMES = {
  en: ['2d 5h', '7h 37m', '37m'], de: ['2T 5h', '7h 37m', '37m'], es: ['2d 5h', '7h 37m', '37m'], it: ['2g 5h', '7h 37m', '37m'],
  pl: ['2d 5h', '7h 37m', '37m'], fr: ['2j 5h', '7h 37min', '37min'], tr: ['2g 5sa', '7sa 37dk', '37dk'], da: ['2d 5t', '7t 37m', '37m'],
} as const;

it('the short time takes two units from an hour on, in the units of each language (#2989)', async () => {
  const minute = 60000, hour = 60 * minute, day = 24 * hour;
  for (const [lang, forms] of Object.entries(SHORT_TIMES)) {
    await loadLang(lang as keyof typeof SHORT_TIMES); setLang(lang as keyof typeof SHORT_TIMES);
    expect([2 * day + 5 * hour, 7 * hour + 37 * minute, 37 * minute].map(left => eventTimeLeft(left, 0)), lang).toEqual(forms);
  }
});

it('the short time changes its form at one day and one hour, rounds up and never shows zero (#2989)', async () => {
  await loadLang('en'); setLang('en');
  const minute = 60000, hour = 60 * minute, day = 24 * hour;
  expect(eventTimeLeft(day, 0)).toBe('1d 0h');
  expect(eventTimeLeft(day - minute, 0)).toBe('23h 59m');
  expect(eventTimeLeft(day - 1, 0)).toBe('1d 0h');
  expect(eventTimeLeft(hour, 0)).toBe('1h 0m');
  expect(eventTimeLeft(hour - minute, 0)).toBe('59m');
  expect(eventTimeLeft(1, 0)).toBe('1m');
  expect(eventTimeLeft(-5000, 0)).toBe('1m');
});

it('names all fourteen modes in every language, each name different from the others and never the raw key (#2441)', async () => {
  const english = ['Heat-up', 'Blitz', 'Giants', 'Ants', 'Trampoline', 'Moon wall', 'Smash court', 'Rubber ball'];
  for (const lang of ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr'] as const) {
    await loadLang(lang); setLang(lang);
    const names = EVENT_PRESETS_V3.map(preset => t(preset.nameKey));
    expect(new Set(names).size, lang).toBe(14);
    for (const [i, name] of names.entries()) {
      expect(name, `${lang} ${EVENT_PRESETS_V3[i]!.eventId}`).not.toMatch(/^event\./);
      expect(name.length).toBeLessThanOrEqual(28);
    }
    if (lang === 'en') expect(names.slice(6)).toEqual(english);
  }
});

it('says once when the event ends, in local time and without a zone or UTC (#2822)', async () => {
  const ends = new Date(2026, 11, 28, 1, 0).getTime();   // a local wall time, so the test holds in every zone
  const said: Record<string, string> = {};
  for (const lang of ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr'] as const) {
    await loadLang(lang); setLang(lang);
    said[lang] = eventEnds(ends).replace(/\s/g, ' ');
    expect(said[lang], lang).not.toMatch(/UTC|GMT|2026|[{}]/);
  }
  expect(said.de).toBe('Endet am Montag, 28. Dezember um 01:00 Uhr');
  expect(said.en).toBe('Ends Monday, December 28 at 1:00 AM');
  // No article before the time: at 1:00 Spanish needs "a la" and Italian "all'", at other hours "a las" and "alle".
  expect(said.es).toBe('Termina: lunes, 28 de diciembre, 1:00');
  expect(said.it).toBe('Termina: lunedì 28 dicembre, 01:00');
});
