import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { QUIPS } from '../../../src/data/quips';
import { randomName } from '../../../src/data/names';
import { ACH } from '../../../src/data/achievements';
import { COLOR_NAMES, colorLabel } from '../../../src/data/colors';
import { COUNTRY_CODES, countries, countryCode } from '../../../src/data/countries';

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
afterEach(() => setLang('de'));
const T = { de, en } as Record<string, Record<string, unknown>>;

describe('localised data', () => {
  it('quips: same counts per trigger, texts differ', () => {
    for (const k of ['player', 'playerGift', 'bot', 'botGreedy', 'gift2p'] as const) {
      setLang('de'); const d = [...QUIPS[k]];
      setLang('en'); const e = [...QUIPS[k]];
      expect(e.length).toBe(d.length);
      expect(e).not.toEqual(d);
    }
  });
  it('names: same list sizes, same pick slots, <=18 chars, differ per language', () => {
    for (const k of ['adj', 'noun', 'title', 'fixed']) expect((en[`name.${k}` as keyof typeof en] as readonly string[]).length).toBe((de[`name.${k}` as keyof typeof de] as readonly string[]).length);
    let differ = 0;
    for (let s = 1; s <= 30; s++) {
      setLang('de'); const a = randomName(lcg(s));
      setLang('en'); const b = randomName(lcg(s));
      expect(b.length).toBeLessThanOrEqual(18);
      if (a !== b) differ++;
    }
    expect(differ).toBeGreaterThan(20);
  });
  it('countries: every code has a name in de and en; en != de for a sample', () => {
    for (const c of COUNTRY_CODES) for (const l of ['de', 'en']) expect(typeof T[l][`country.${c}`]).toBe('string');
    setLang('de'); const d = countries();
    setLang('en'); const e = countries();
    expect(d).toContainEqual(['DE', 'Deutschland']);
    expect(e).toContainEqual(['DE', 'Germany']);
    expect(e.map(x => x[0]).sort()).toEqual(d.map(x => x[0]).sort());   // same codes; the order follows each language's names (#2161)
  });
  it('achievements: every id and tier has a name in both languages', () => {
    for (const a of ACH) for (const l of ['de', 'en'] as const) {
      setLang(l);
      expect(a.name).not.toMatch(/^ach\./);
      expect(a.tiers.length).toBeGreaterThan(0);
      for (const [, title] of a.tiers) expect(title).not.toMatch(/^ach\./);
    }
    setLang('de'); const d = ACH[0].name;
    setLang('en'); expect(ACH[0].name).not.toBe(d);
  });
  it('colors: every id has a label in both languages', () => {
    setLang('en');
    expect(colorLabel('Blau')).toBe('Blue');
    for (const c of COLOR_NAMES) expect(colorLabel(c)).not.toMatch(/^color\./);
    setLang('de'); expect(colorLabel('Grün')).toBe('Grün');
  });
  it('countryCode: codes, old german names, flag labels, empty and garbage', () => {
    expect(countryCode('AT')).toBe('AT');
    expect(countryCode('Österreich')).toBe('AT');
    expect(countryCode('🇨🇭 Schweiz')).toBe('CH');
    expect(countryCode('🇬🇧 United Kingdom')).toBe('GB');
    expect(countryCode('germany')).toBe('DE');
    expect(countryCode('🇫🇷')).toBe('FR');
    expect(countryCode('')).toBe('DE');
    expect(countryCode(undefined)).toBe('DE');
    expect(countryCode('Atlantis')).toBe('DE');
    expect(countryCode(42)).toBe('DE');
  });
});
