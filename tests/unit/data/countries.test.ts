import { afterEach, describe, expect, it } from 'vitest';
import { ICON_GROUPS } from '../../../src/config/icon-groups';
import { COUNTRY_CODES, countries, countryCode, flagCode } from '../../../src/data/countries';
import { setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

const EMOJI = /[\u{1F1E6}-\u{1F1FF}\p{Extended_Pictographic}\u{FE0F}]/u;

describe('countries', () => {
  it('lists plain localized names for the native picker, no flag emoji', () => {
    const list = countries();
    expect(list[0]).toEqual(['DE', 'Deutschland']);
    for (const [, label] of list) expect(label).not.toMatch(EMOJI);
    setLang('en');
    expect(countries()[0]).toEqual(['DE', 'Germany']);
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
