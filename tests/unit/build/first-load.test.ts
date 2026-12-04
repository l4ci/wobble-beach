import { describe, expect, it } from 'vitest';
import { firstLoadFiles, startupLanguages, withImports } from '../../../build/first-load';

const bundle = {
  'entry.js': { type: 'chunk' as const, imports: ['shared.js'], viteMetadata: { importedCss: new Set(['entry.css']) } },
  'boot.js': { type: 'chunk' as const, imports: ['shared.js', 'shop.js'], viteMetadata: { importedCss: new Set(['boot.css']) } },
  'shop.js': { type: 'chunk' as const, imports: ['shared.js'] },
  'shared.js': { type: 'chunk' as const, imports: ['entry.js'] },
  'de.js': { type: 'chunk' as const, imports: ['shared.js'] },
  'en.js': { type: 'chunk' as const, imports: ['shared.js'] },
  'later.js': { type: 'chunk' as const, imports: [] },
};

describe('first-load build manifest', () => {
  it('includes fallbacks and differing browser/URL languages without loading every table', () => {
    expect(startupLanguages('de')).toEqual(['de']);
    expect(startupLanguages('en')).toEqual(['en']);
    expect(startupLanguages('es')).toEqual(['es', 'de', 'en']);
    expect(startupLanguages('fr', 'pl')).toEqual(['fr', 'pl', 'de', 'en']);
    expect(startupLanguages('en', 'de')).toEqual(['en', 'de']);
  });
  it('follows static imports once, including cycles, and respects already-loaded entry chunks', () => {
    expect(withImports(bundle, ['boot.js'], new Set(['entry.js'])))
      .toEqual(['boot.js', 'shared.js', 'shop.js']);
  });

  it('counts the document, startup closure, chunk CSS and preloads relative to a nested entry', () => {
    const html = '<link rel="preload" href="../font.woff2" as="font">'
      + '<link rel="stylesheet" href="../entry.css">'
      + '<link rel="modulepreload" href="../boot.js">'
      + '<link rel="canonical" href="https://wobble-beach.gg/de/">';
    expect(firstLoadFiles(bundle, 'de/index.html', html, ['entry.js', 'boot.js', 'de.js']))
      .toEqual(['boot.css', 'boot.js', 'de.js', 'de/index.html', 'entry.css', 'entry.js', 'font.woff2', 'shared.js', 'shop.js']);
  });

  it('counts one selected language at the root and excludes chunks deferred until later', () => {
    const de = firstLoadFiles(bundle, 'index.html', '', ['entry.js', 'boot.js', 'de.js']);
    const en = firstLoadFiles(bundle, 'index.html', '', ['entry.js', 'boot.js', 'en.js']);
    expect(de).toContain('de.js');
    expect(de).not.toContain('en.js');
    expect(en).toContain('en.js');
    expect(en).not.toContain('de.js');
    expect(de).not.toContain('later.js');
  });
});
