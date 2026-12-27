import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');
const rel = (file: string): string => relative(ROOT, file).replaceAll('\\', '/');

/** Files the start loads: the static imports, followed from the entry and the two chunks it asks for at once (`main.ts`). */
function startFiles(): Map<string, string> {
  const files = new Map<string, string>(), open = ['src/main.ts', 'src/app/bootstrap.ts', 'src/app/wiring.ts'].map(f => join(ROOT, f));
  while (open.length) {
    const file = open.pop()!;
    if (files.has(rel(file))) continue;
    const text = readFileSync(file, 'utf8');
    files.set(rel(file), text);
    for (const [, clause, spec] of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:([^'";]*?)\s+from\s+)?['"](\.[^'"]+)['"]/gm)) {
      const names = /^\{([\s\S]*)\}$/.exec(clause?.trim() ?? '')?.[1];
      if (names !== undefined && names.split(',').every(n => !n.trim() || n.trim().startsWith('type '))) continue;   // types only: no file at run time
      const target = [`${spec}.ts`, `${spec}/index.ts`].map(p => resolve(file, '..', p)).find(p => existsSync(p));
      if (target) open.push(target);
    }
  }
  return files;
}
const START = startFiles();

it('leaves the Settings, Account and match setup cards out of the start', () => {
  expect(START.size).toBeGreaterThan(300);
  expect([...START.keys()].filter(f => /^src\/ui\/screens\/(settings|account|match-setup)\.ts$/.test(f))).toEqual([]);
});

const LATE_FILES = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/late.ts', { eager: true });
const START_TEXTS = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/start.ts', { eager: true });
const table = (modules: typeof LATE_FILES, lang: string): Record<string, unknown> => {
  const module = Object.entries(modules).find(([path]) => path.includes(`/lang/${lang}/`))?.[1];
  return module ? Object.values(module)[0] : {};
};

describe('texts of the late screens', () => {
  const late = Object.keys(table(LATE_FILES, 'de'));

  it('has the same late keys in every language, none of them in the start part too', async () => {
    const { LANGS } = await import('../../../src/i18n');
    expect(late.length).toBeGreaterThan(400);
    for (const lang of LANGS) {
      expect(Object.keys(table(LATE_FILES, lang)).sort(), lang).toEqual([...late].sort());
      expect(late.filter(key => key in table(START_TEXTS, lang)), lang).toEqual([]);
    }
  });

  // A late key on the first screen would show its name until the late part is there.
  it('holds no text the start can show', () => {
    expect(late.length).toBeGreaterThan(0);
    const keys = new Set(late), found: string[] = [];
    for (const [file, text] of [...START, ['index.html', readFileSync(join(ROOT, 'index.html'), 'utf8')] as const]) {
      if (file.startsWith('src/i18n/lang/')) continue;
      for (const [, key] of text.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)+)['"`]/gi)) if (keys.has(key)) found.push(`${file}: ${key}`);
      if (file === 'src/ui/text-keys.ts') continue;   // its builders are checked by their users below
      for (const [, prefix] of text.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)*\.[\w-]*)(?:\$\{|['"`]\s*\+)/gi)) {
        const hit = late.find(key => key.startsWith(prefix));
        if (hit) found.push(`${file}: ${prefix}… reaches ${hit}`);
      }
      if (/\b(adminFieldKey|visitModeKey)\b/.test(text)) found.push(`${file}: builds admin keys`);
    }
    expect(found).toEqual([]);
  });
});

describe('loading the late part', () => {
  const START_KEY = 'menu.main.play' as never, LATE_KEY = 'screens.credits.tribute' as never;
  const fresh = async () => { vi.resetModules(); return import('../../../src/i18n'); };
  const FR_LATE = '../../../src/i18n/lang/fr/late';
  beforeEach(() => { vi.resetModules(); vi.doUnmock(FR_LATE); });

  it('comes on demand, in the active language', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr');
    expect(i18n.t(START_KEY)).not.toBe(START_KEY);
    await i18n.loadLateTexts();
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
  });

  it('comes with the start part of the next language once it was asked for, so a switch shows no key', async () => {
    const i18n = await fresh();
    await i18n.loadLang('de'); i18n.setLang('de');
    await i18n.loadLateTexts();
    expect(i18n.isLoaded('fr')).toBe(false);
    await i18n.loadLang('fr'); i18n.setLang('fr');
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
  });

  it('counts a language as not loaded while its late part is missing but wanted', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr');
    await i18n.loadLang('de'); i18n.setLang('de');
    expect(i18n.isLoaded('fr')).toBe(true);
    await i18n.loadLateTexts();
    expect(i18n.isLoaded('fr')).toBe(false);
  });

  it('fetches itself on a miss and redraws, without a fallback table', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr');
    const redraw = vi.fn();
    i18n.onLangChange(redraw);
    expect(i18n.t(LATE_KEY)).toBe(LATE_KEY);
    await vi.waitFor(() => expect(redraw).toHaveBeenCalledWith('fr'));
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
    expect(i18n.isLoaded('en')).toBe(false);
  });

  it('rejects when it does not arrive, and a later call tries again', async () => {
    let fail = true;
    vi.doMock(FR_LATE, async () => { if (fail) throw new Error('offline'); return vi.importActual(FR_LATE); });
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr');
    await expect(i18n.loadLateTexts()).rejects.toThrow();
    expect(i18n.t(START_KEY)).not.toBe(START_KEY);
    fail = false;
    await i18n.loadLateTexts();
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
  });
});
