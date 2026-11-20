import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LANGS, loadLangWithFallback, setLang, t, type Lang } from '../../../src/i18n';
import { TEXT_KEY_FAMILIES } from '../../../src/ui/text-keys';
import { COLOR_NAMES, colorLabel } from '../../../src/data/colors';
import { ACH } from '../../../src/data/achievements';
import { COUNTRY_FLAGS, countryName } from '../../../src/data/countries';
import { BALL_STYLES } from '../../../src/render/ball-styles';

// Every runtime-built key must resolve in every language, and from that language's own table, not via the fallback.
type Table = Record<string, unknown>;
const tables = {} as Record<Lang, Table>;
beforeAll(async () => {
  for (const lang of LANGS) {
    await loadLangWithFallback(lang);
    tables[lang] = (await import(`../../../src/i18n/lang/${lang}/index.ts`) as Record<string, Table>)[lang];
  }
});
afterEach(() => setLang('de'));

/** One row per value: the key, and the text the call site renders in the active language. */
type Row = readonly [value: string, key: string, text: () => string];
const missing = (rows: () => readonly Row[]): string[] => LANGS.flatMap(lang => {
  setLang(lang);
  return rows().flatMap(([value, key, text]) =>
    typeof tables[lang][key] !== 'string' || text() === key ? [`${lang}: ${key} (value ${value})`] : []);
});

describe('runtime-built text key families', () => {
  it.each(TEXT_KEY_FAMILIES.map(f => [f.name, f] as const))('%s resolves in every language', (_name, f) => {
    expect(f.keys().length).toBeGreaterThan(0);
    expect(missing(() => f.keys().map(([v, k]): Row => [v, k, () => t(k)]))).toEqual([]);
  });
});

describe('data text key families', () => {
  const DATA: Record<string, () => readonly Row[]> = {
    color: () => COLOR_NAMES.map((c): Row => [c, `color.${c}`, () => colorLabel(c)]),
    achievementName: () => ACH.map((a): Row => [a.id, `ach.${a.id}.name`, () => a.name]),
    achievementTier: () => ACH.flatMap(a => a.tiers.map((_tier, i): Row => [`${a.id}#${i}`, `ach.${a.id}.t${i}`, () => a.tiers[i][1]])),
    country: () => COUNTRY_FLAGS.map(([code]): Row => [code, `country.${code}`, () => countryName(code)]),
    ball: () => BALL_STYLES.map((b, i): Row => [String(i), `ball.${i}`, () => b.name]),
  };
  it.each(Object.entries(DATA))('%s resolves in every language', (_name, rows) => {
    expect(rows().length).toBeGreaterThan(0);
    expect(missing(rows)).toEqual([]);
  });
});
