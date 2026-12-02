import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// A text key built at runtime (`rarity.${r}`) is a claim the type system cannot check. Every such key belongs to a
// family in `ui/text-keys.ts` (or one of the data families below), and `dynamic-keys.test.ts` proves each family
// resolves in every language. This test keeps new call sites from building keys anywhere else.
const SRC = join(process.cwd(), 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
});
const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const UNCHECKED = /\btextKey\s*\(|\bas\s+TextKey\b/;

/** Files allowed to turn a string into a `TextKey`, each with the reason a test still covers it. */
const ALLOWED: Record<string, string> = {
  'i18n/index.ts': 'defines the textKey seam',
  'ui/text-keys.ts': 'the checked key families',
  'ui/i18n-dom.ts': 'static data-i18n attributes in templates, not runtime-built keys',
  'data/colors.ts': 'color family, checked over the colour list',
  'data/achievements.ts': 'achievement family, checked over ACHIEVEMENTS',
  'data/countries.ts': 'country family, checked over COUNTRY_CODES',
  'data/career.ts': 'career opponent names, checked over CAREER in tests/unit/data/career-table.test.ts',
};

describe('runtime-built text keys', () => {
  it('are built only in the checked families', () => {
    const offenders = files(SRC).map(f => relative(SRC, f))
      .filter(rel => !(rel in ALLOWED))
      .flatMap(rel => stripComments(readFileSync(join(SRC, rel), 'utf8')).split('\n')
        .flatMap((line, i) => UNCHECKED.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []));
    expect(offenders).toEqual([]);
  });
  it.each(Object.keys(ALLOWED))('exemption %s still exists and still builds keys', rel => {
    expect(existsSync(join(SRC, rel)), rel).toBe(true);
    expect(UNCHECKED.test(stripComments(readFileSync(join(SRC, rel), 'utf8'))), rel).toBe(true);
  });
});
