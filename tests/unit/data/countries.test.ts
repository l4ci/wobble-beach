import { afterEach, describe, expect, it } from 'vitest';
import { ICON_GROUPS } from '../../../src/config/icon-groups';
import { COUNTRY_CODES, countries, countryCode, countryFromLocales, flagCode } from '../../../src/data/countries';
import { setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

const EMOJI = /[\u{1F1E6}-\u{1F1FF}\p{Extended_Pictographic}\u{FE0F}]/u;

describe('countries', () => {
  it('lists plain localized names for the native picker, no flag emoji', () => {
    const list = countries();
    expect(list).toContainEqual(['DE', 'Deutschland']);
    for (const [, label] of list) expect(label).not.toMatch(EMOJI);
    setLang('en');
    expect(countries()).toContainEqual(['DE', 'Germany']);
  });

  it('starts with "no country", then sorts by name in the active language, not DE/AT/CH first (#2161)', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      const list = countries();
      expect(list[0][0]).toBe('XX');
      const names = list.slice(1).map(([, label]) => label);
      expect(names).toEqual([...names].sort(new Intl.Collator(lang).compare));
      expect(list.slice(0, 3).map(([c]) => c)).not.toEqual(['DE', 'AT', 'CH']);
    }
    setLang('en');
    expect(countries()[1]).toEqual(['AR', 'Argentina']);
  });

  it('has a drawn flag for every code, the neutral one included', () => {
    expect(COUNTRY_CODES).toContain('XX');
    expect(ICON_GROUPS.flag.map(f => f.id)).toEqual([...COUNTRY_CODES]);
  });

  it('maps unknown codes to the neutral flag', () => {
    expect(flagCode('DE')).toBe('DE');
    expect(flagCode('XX')).toBe('XX');
    expect(flagCode('ZZ')).toBe('XX');
    expect(flagCode('')).toBe('XX');
  });
});

describe('countryCode: legacy save values', () => {
  it.each([
    ['DE', 'DE'], ['de', 'DE'], ['🇩🇪', 'DE'], ['🇩🇪 Deutschland', 'DE'], ['🇬🇧 United Kingdom', 'GB'],
    ['Germany', 'DE'], ['Österreich', 'AT'], ['🇯🇵', 'JP'], ['🏳️', 'XX'], ['🏳️ Keine Angabe', 'XX'], ['Prefer not to say', 'XX'],
  ])('%s -> %s', (raw, code) => {
    expect(countryCode(raw, 'FALLBACK')).toBe(code);
  });

  it('falls back for values it cannot read', () => {
    expect(countryCode(42)).toBe('DE');
    expect(countryCode('Atlantis', 'XX')).toBe('XX');
  });
});

describe('countryFromLocales: the default country of a new profile (#2161)', () => {
  it.each([
    [['de-AT', 'de'], 'AT'], [['en-US'], 'US'], [['pt-BR', 'en-US'], 'BR'], [['fr', 'de-CH'], 'CH'], [['zh-Hans-CN'], 'CN'],
  ] as const)('%j -> %s: the region of the first tag that has one', (tags, code) => {
    expect(countryFromLocales(tags)).toBe(code);
  });

  it.each([
    [['de']], [['en']], [['lb-LU']], [['es-419']], [[]], [['not a tag']],
  ] as const)('%j -> no country: no region, or one outside the list', tags => {
    expect(countryFromLocales(tags)).toBe('XX');
  });
});
