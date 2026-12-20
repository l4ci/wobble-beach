import { afterEach, expect, it } from 'vitest';
import { setLang, type Lang } from '../../../src/i18n';
import { openMatchLimit } from '../../../src/ui/components/open-match-notice';

const MIN = 60_000, HOUR = 60 * MIN;
afterEach(() => { setLang('en'); });

const LIMITS: Record<Lang, [long: string, one: string, short: string]> = {
  en: ['Finish within 5 hours and 20 minutes', 'Finish within 1 hour and 1 minute', 'Finish within 2 minutes'],
  de: ['Beende es innerhalb von 5 Stunden und 20 Minuten', 'Beende es innerhalb von 1 Stunde und 1 Minute', 'Beende es innerhalb von 2 Minuten'],
  fr: ["Termine-le d'ici 5 heures et 20 minutes", "Termine-le d'ici 1 heure et 1 minute", "Termine-le d'ici 2 minutes"],
  es: ['Termínalo en menos de 5 horas y 20 minutos', 'Termínalo en menos de 1 hora y 1 minuto', 'Termínalo en menos de 2 minutos'],
  it: ['Finiscila entro 5 ore e 20 minuti', 'Finiscila entro 1 ora e 1 minuto', 'Finiscila entro 2 minuti'],
  pl: ['Dokończ w ciągu 5 godzin i 20 minut', 'Dokończ w ciągu 1 godziny i 1 minuty', 'Dokończ w ciągu 2 minut'],
  da: ['Gør den færdig inden for 5 timer og 20 minutter', 'Gør den færdig inden for 1 time og 1 minut', 'Gør den færdig inden for 2 minutter'],
  tr: ['5 saat ve 20 dakika içinde bitir', '1 saat ve 1 dakika içinde bitir', '2 dakika içinde bitir'],
};

it.each(Object.entries(LIMITS) as [Lang, string[]][])('the open card says until when to finish the match in %s (#2733)', (lang, expected) => {
  setLang(lang);
  expect([5 * HOUR + 20 * MIN, HOUR + MIN, 2 * MIN].map(left => openMatchLimit(left, 0))).toEqual(expected);
});

it('counts a full day in hours and never shows less than a minute', () => {
  expect(openMatchLimit(24 * HOUR, 0)).toBe('Finish within 24 hours and 0 minutes');
  expect(openMatchLimit(1, 0)).toBe('Finish within 1 minute');
});
