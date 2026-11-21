import { describe, expect, it } from 'vitest';
import { LANGS, LANGUAGES, detectLang, isLang, languageFromPath, loadLang } from '../../../src/i18n';
import { findBrowserLanguage, fallbackValue } from '../../../src/i18n/registry';
import { de } from '../../../src/i18n/lang/de';

describe('language registry', () => {
  it('registers exactly the eight agreed languages and publishes only approved catalogues', async () => {
    expect(LANGUAGES.map(l => l.code)).toEqual(['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']);
    expect(LANGS).toEqual(['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']);
    for (const entry of LANGUAGES) {
      expect(entry.path).toBe(`/${entry.code}/`);
      expect(entry.name.length).toBeGreaterThan(0);
      if (entry.public) expect(entry.complete).toBe(true);
      expect(isLang(entry.code)).toBe(entry.public);
      expect(languageFromPath(entry.path)).toBe(entry.public ? entry.code : null);
    }
    expect(LANGUAGES.filter(entry => entry.complete).map(entry => entry.code)).toEqual(['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']);
    for (const code of LANGUAGES.filter(entry => entry.complete).map(entry => entry.code)) {
      await loadLang(code);
      const module = await import(`../../../src/i18n/lang/${code}/index.ts`) as Record<string, Record<string, unknown>>;
      const catalogue = module[code];
      expect(Object.keys(catalogue).sort(), code).toEqual(Object.keys(de).sort());
    }
  });
  it('takes the first public browser match by primary subtag', () => {
    expect(detectLang(['es-MX', 'fr-CA', 'de-AT', 'en-US'])).toBe('es');
    expect(detectLang(['zz', 'EN-gb', 'de'])).toBe('en');
    expect(detectLang([])).toBe('en');
    expect(detectLang(['sv-SE', 'tr-TR'])).toBe('tr');
    expect(detectLang(['sv-SE', 'nl'])).toBe('en');
    for (const code of ['es', 'it', 'fr', 'pl', 'tr', 'da']) expect(detectLang(`${code}-XX`)).toBe(code);
    const fixture = [
      { code: 'fixture', name: 'Fixture', english: 'Fixture', path: '/fixture/', complete: true, public: true },
      { code: 'unpublished', name: 'Unpublished', english: 'Unpublished', path: '/unpublished/', complete: true, public: false },
      { code: 'pending', name: 'Pending', english: 'Pending', path: '/pending/', complete: false, public: false },
    ];
    expect(findBrowserLanguage(['pending-AA', 'unpublished-AA', 'FIXTURE-BB'], fixture)?.code).toBe('fixture');
  });
  it('uses the chosen fixture language, English, German, then undefined', () => {
    const values: Record<string, string> = { fixture: 'chosen', en: 'English', de: 'German' };
    const read = (code: string) => values[code];
    expect(fallbackValue('fixture', read)).toBe('chosen');
    delete values.fixture;
    expect(fallbackValue('fixture', read)).toBe('English');
    delete values.en;
    expect(fallbackValue('fixture', read)).toBe('German');
    delete values.de;
    expect(fallbackValue('fixture', read)).toBeUndefined();
  });
});
