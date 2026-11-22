import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { nextMessageIndex } from '../../../src/ui/components/spinner';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { es } from '../../../src/i18n/lang/es';
import { it as itLang } from '../../../src/i18n/lang/it';
import { pl } from '../../../src/i18n/lang/pl';
import { fr } from '../../../src/i18n/lang/fr';
import { tr } from '../../../src/i18n/lang/tr';
import { da } from '../../../src/i18n/lang/da';
import { LANGS } from '../../../src/i18n/registry';
import { BALL_PANELS } from '../../../src/ui/components/logo';

describe('nextMessageIndex', () => {
  it('never repeats the previous message', () => {
    for (let last = 0; last < 12; last++) {
      for (let k = 0; k < 24; k++) expect(nextMessageIndex(12, last, () => k / 24)).not.toBe(last);
    }
  });
  it('reaches every other index and stays in range', () => {
    const seen = new Set<number>();
    for (let k = 0; k < 11; k++) seen.add(nextMessageIndex(12, 5, () => (k + 0.5) / 11));
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11].sort((a, b) => a - b));
  });
  it('may pick any index when nothing was shown yet', () => {
    expect(nextMessageIndex(12, -1, () => 0)).toBe(0);
    expect(nextMessageIndex(12, -1, () => 0.999)).toBe(11);
  });
  it('copes with a single message', () => { expect(nextMessageIndex(1, 0, () => 0.5)).toBe(0); });
});

const tables = { de, en, es, it: itLang, pl, fr, tr, da };

describe('loading messages', () => {
  it('have at least 10 entries per language, unique and non-empty', () => {
    for (const list of Object.values(tables).map(table => table['loading.messages'])) {
      expect(list.length).toBeGreaterThanOrEqual(10);
      expect(new Set(list).size).toBe(list.length);
      for (const m of list) expect(m.trim()).not.toBe('');
    }
  });
});

describe('boot loading markup in index.html', () => {
  const html = readFileSync('index.html', 'utf8');
  const boot = html.slice(html.indexOf('id="boot-loading"'), html.indexOf('</script>', html.indexOf('id="boot-loading"')));
  it('is plain markup before the module script', () => {
    expect(html.indexOf('id="boot-loading"')).toBeGreaterThan(-1);
    expect(html.indexOf('id="boot-loading"')).toBeLessThan(html.indexOf('type="module"'));
  });
  it('announces the message politely and hides the ball from screen readers', () => {
    expect(boot).toMatch(/role="status"[^>]*aria-live="polite"|aria-live="polite"[^>]*role="status"/);
    expect(boot).toMatch(/class="ws-ball"[^>]*aria-hidden="true"/);
  });
  it('carries the same ball as the logo', () => {
    const squash = (s: string): string => s.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
    expect(squash(boot).replaceAll('wb-boot-clip', 'wb-logo-clip')).toContain(squash(BALL_PANELS));
  });
  it('carries the same message pools as the i18n tables, one per public language', () => {
    expect(boot).toContain(JSON.stringify(Object.fromEntries(LANGS.map(code => [code, tables[code]['loading.messages']]))));
  });
  /** Runs the inline boot script against a stub page and returns the language it chose and the message it showed. */
  function runBoot(pathname: string, languages: readonly string[]): { lang: string; text: string } {
    const source = html.slice(html.indexOf('<script>', html.indexOf('id="boot-loading"')) + '<script>'.length, html.indexOf('</script>', html.indexOf('id="boot-loading"')));
    const shown: string[] = [];
    const msg = { replaceChildren: (span: { textContent: string }) => shown.push(span.textContent) };
    const el = { lang: '', isConnected: true, querySelector: () => msg };
    runInNewContext(source, {
      document: { getElementById: () => el, createElement: () => ({ textContent: '' }) },
      location: { pathname }, navigator: { languages, language: languages[0] ?? '' },
      Math, setInterval: () => 0, clearInterval: () => undefined,
    });
    return { lang: el.lang, text: shown[0] ?? '' };
  }
  it('follows the language of the URL path, like the app', () => {
    for (const code of LANGS) {
      const { lang, text } = runBoot(`/${code}/`, ['de-DE']);
      expect(lang).toBe(code);
      expect(tables[code]['loading.messages']).toContain(text);
    }
    expect(runBoot('/fr/index.html', ['en-US']).lang).toBe('fr');
  });
  it('follows the first supported browser language without a path language, else English', () => {
    expect(runBoot('/', ['pl-PL', 'de-DE']).lang).toBe('pl');
    expect(runBoot('/', ['nl-NL', 'da']).lang).toBe('da');
    expect(runBoot('/', ['TR']).lang).toBe('tr');
    expect(runBoot('/', ['de-AT']).lang).toBe('de');
    expect(runBoot('/', ['nl-NL']).lang).toBe('en');
    expect(runBoot('/', []).lang).toBe('en');
  });
});
