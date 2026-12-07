import { describe, expect, it } from 'vitest';
import { firstLoadFiles, lazyStages, startupLanguages, withImports } from '../../../build/first-load';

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

  it('splits dynamic chunks into stages, counting only what the menu has not loaded yet', () => {
    const lazy = {
      ...bundle,
      'stats.js': { type: 'chunk' as const, isDynamicEntry: true, moduleIds: ['/r/src/ui/screens/stats.ts'], imports: ['shared.js', 'row.js'], viteMetadata: { importedCss: new Set(['stats.css']) } },
      'shop-screen.js': { type: 'chunk' as const, isDynamicEntry: true, facadeModuleId: '/r/src/ui/screens/shop.ts', moduleIds: ['/r/src/ui/screens/shop-model.ts', '/r/src/ui/screens/shop.ts'], imports: ['row.js'] },
      'row.js': { type: 'chunk' as const, imports: [] },
      'pl.js': { type: 'chunk' as const, isDynamicEntry: true, moduleIds: ['/r/src/i18n/lang/pl/index.ts'], imports: ['shared.js'] },
      'match.js': { type: 'chunk' as const, isDynamicEntry: true, moduleIds: ['/r/src/game/view.ts'], imports: [] },
      'boot.js': { ...bundle['boot.js'], isDynamicEntry: true, moduleIds: ['/r/src/app/bootstrap.ts'] },
    };
    const stageOf = (ids: string[]) => {
      const screen = /\/src\/ui\/screens\/(\w+)\.ts$/.exec(ids[0])?.[1];
      const lang = /\/src\/i18n\/lang\/(\w+)\/index\.ts$/.exec(ids[0])?.[1];
      return screen ? { stage: 'screen' as const, name: screen } : lang ? { stage: 'language' as const, name: lang } : undefined;
    };
    const { stages, unstaged } = lazyStages(lazy, new Set(['entry.js', 'boot.js', 'shared.js', 'shop.js']), stageOf);
    expect(stages.screen).toEqual([
      { name: 'stats', files: ['row.js', 'stats.css', 'stats.js'] },
      { name: 'shop', files: ['row.js', 'shop-screen.js'] },
    ]);
    expect(stages.language).toEqual([{ name: 'pl', files: ['pl.js'] }]);
    expect(stages['game-view']).toEqual([]);
    // A dynamic chunk no stage claims, and any chunk no stage reaches, must fail the budget check.
    expect(unstaged).toEqual(['de.js', 'en.js', 'later.js', 'match.js']);
  });
});
