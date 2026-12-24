import { expect, it } from 'vitest';
import { eventEnds, eventRemaining, eventRemainingShort } from '../../../src/ui/components/weekly-event-entry';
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
