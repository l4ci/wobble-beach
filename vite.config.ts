import { LANGS, langPath } from './src/i18n/registry';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin, Rollup } from 'vite';
import { sharedAliases, vitestCachePath } from './build/checkout';
import { languageEntry, rootEntry } from './build/language-entries';
import { sitemapXml } from './build/seo-files';
import { firstLoadFiles, lazyStages, startupLanguages, withImports, type LazyStage } from './build/first-load';
import { configDefaults, defineConfig } from 'vitest/config';

type OutputBundle = Rollup.OutputBundle;
type OutputChunk = Rollup.OutputChunk;

/** Path with forward slashes, so regexes and hashes match on Windows too. */
const posix = (path: string): string => path.split('\\').join('/');

/** Every file under `dir`, sorted by path, so the hash does not depend on directory order. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap(e => (e.isDirectory() ? sourceFiles(join(dir, e.name)) : [join(dir, e.name)]))
    .sort();
}

/** First 12 hex chars of SHA-256 over client and shared sources and the package version: no `.git` needed, so Docker builds agree with local ones. */
function buildId(): string {
  const hash = createHash('sha256');
  for (const f of [...sourceFiles('src'), ...sourceFiles('packages/shared/src')]) hash.update(posix(f)).update(readFileSync(f));
  hash.update((JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version);
  return hash.digest('hex').slice(0, 12);
}

/**
 * Writes the build id to the file named by `BUILD_ID_FILE` after a build (Docker only: `deploy/Dockerfile.web` copies it
 * into the web image, where `deploy/deploy.sh` reads it). The id has one source, `buildId()`; no shell copy of the hash.
 */
function buildIdFilePlugin(id: string): Plugin {
  return {
    name: 'wobble-build-id-file',
    apply: 'build',
    closeBundle() {
      const file = process.env.BUILD_ID_FILE;
      if (file) writeFileSync(file, `${id}\n`);
    },
  };
}

/** Sets `%VERSION%` in index.html from the `VERSION` file (dev and build). */
function versionPlugin(): Plugin {
  return {
    name: 'wobble-version',
    transformIndexHtml: (html) =>
      html.replaceAll('%VERSION%', readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim()),
  };
}

/** `lang-de` for the start part of the German texts, `lang-de-late` for the late one (#2951), `lang-de-admin` for that of the admin screens (#3129), else undefined. */
const langChunkName = (facade: string | null): string | undefined => {
  const [, code, part] = /\/i18n\/lang\/(\w+)\/(start|late|admin)\.ts$/.exec(posix(facade ?? '')) ?? [];
  return code && `lang-${code}${part === 'start' ? '' : `-${part}`}`;
};

const chunkOf = (bundle: OutputBundle, test: (facade: string) => boolean): OutputChunk[] =>
  Object.values(bundle).filter((o): o is OutputChunk => o.type === 'chunk' && !!o.facadeModuleId && test(posix(o.facadeModuleId)));

/** Chunks holding each boot module: Rollup leaves `facadeModuleId` null on a dynamic entry that itself imports lazily (#1878). */
const bootChunks = (bundle: OutputBundle, modules: RegExp[]): OutputChunk[] => modules.map(module => {
  const found = Object.values(bundle).find((o): o is OutputChunk => o.type === 'chunk' && o.moduleIds.some(id => module.test(posix(id))));
  if (!found) throw new Error(`Missing boot chunk: ${module}`);
  return found;
});

/** Dynamic entries of the game view (S2 in `build/first-load-budget.json`): match-only code behind the start wait (#2088). */
const GAME_VIEW_MODULES: RegExp[] = [/\/src\/app\/(game-view|online-match-code|online-connection|online\/return-app)\.ts$/];   // the way back into an online match (#2964) loads beside it

/** Load stage of a lazy chunk by the modules it holds; `scripts/check-size-budget.mjs` fails on a chunk this does not place. */
const stageOf = (moduleIds: string[]): { stage: LazyStage; name: string } | undefined => {
  for (const id of moduleIds) {
    const [, lang, half] = /\/src\/i18n\/lang\/(\w+)\/(start|late|playtest|team|admin)\.ts$/.exec(id) ?? [];
    if (half === 'admin') return { stage: 'admin-texts', name: lang };
    if (lang) return { stage: 'language', name: half === 'start' ? lang : `${lang} ${half}` };
    if (id.endsWith('/src/render/arenas/index.ts')) return { stage: 'arenas', name: 'illustrations' };
    // The styles of the late screens (#3046): every late screen waits for them.
    if (id.includes('/src/styles/late.css')) return { stage: 'screen', name: 'late styles' };
    if (id.includes('/src/styles/late-collection.css')) return { stage: 'screen', name: 'late collection styles' };
    // The result boards' styles (#3259) load with the game view, before every match.
    if (id.includes('/src/styles/result.css')) return { stage: 'game-view', name: 'result styles' };
    // The visitors of the old beach (#3046): loaded after the menu, for old replays and for the stand-in of late arena art.
    if (id.endsWith('/src/render/gimmicks/index.ts')) return { stage: 'arenas', name: 'old visitors' };
    if (GAME_VIEW_MODULES.some(m => m.test(id))) return { stage: 'game-view', name: id.slice(id.lastIndexOf('/src/') + 1) };
    // The placement of the home's wobble button (#3262): with its screen part, after the home is up.
    if (id.endsWith('/src/app/home-figure.ts')) return { stage: 'screen', name: 'home-figure' };
    const screen = /\/src\/ui\/screens\/([\w-]+)\.ts$/.exec(id)?.[1];
    if (screen) return { stage: 'screen', name: screen };
    // Skin part files load on demand (#2091), one chunk each; a row counts the file with the helper chunks it imports.
    const part = /\/src\/render\/skins\/parts\/([\w-]+)\.ts$/.exec(id)?.[1];
    if (part) return { stage: 'parts', name: part };
    // News texts (#2089): one chunk per post and language, and the small module that knows their paths.
    const post = /\/src\/data\/news\/([\w.-]+)\.json$/.exec(id)?.[1];
    if (post) return { stage: 'screen', name: `news/${post}` };
    if (id.endsWith('/src/data/news-text.ts')) return { stage: 'screen', name: 'news-text' };
    // The QR encoder (#2586): loaded by the first screen that shows a link, shared by the room board and the invite tab.
    if (/\/src\/ui\/components\/qr-(svg|encode)\.ts$/.test(id)) return { stage: 'screen', name: 'qr-code' };
    // The invite row and its QR popup (#3249): loaded by the room board and the Invite tab.
    if (/\/src\/ui\/components\/(invite-row|qr-popup)\.ts$/.test(id)) return { stage: 'screen', name: 'invite-row' };
    // The friends list of a waiting room and the friends row it shares with the friends screen (#3248).
    if (/\/src\/ui\/components\/(room-friends|friend-row)\.ts$/.test(id)) return { stage: 'screen', name: 'room-friends' };
    // The weekend medal and its popup (#2992): loaded after the home screen, on Saturday and Sunday only.
    if (id.endsWith('/src/ui/components/weekend-medal.ts')) return { stage: 'screen', name: 'weekend-medal' };
    // A friend's invitation to a tournament (#2892): loaded when the first one arrives.
    if (id.endsWith('/src/ui/components/tour-offer.ts')) return { stage: 'screen', name: 'tour-offer' };
    // Messages to a closed game (#3210): loaded by a signed-in start and the Alerts tab; the offer card when it is first asked.
    const push = /\/src\/app\/push\/(service|device)\.ts$/.exec(id)?.[1];
    if (push) return { stage: 'screen', name: `push-${push}` };
    if (id.endsWith('/src/ui/components/push-offer.ts')) return { stage: 'screen', name: 'push-offer' };
    // The question for a rating (#3096): loaded after the first finished match.
    if (id.endsWith('/src/app/rating-ask-card.ts')) return { stage: 'screen', name: 'rating-ask' };
    // The wobble pictures: loaded by the first screen that shows one, and by the onboarding form after its first paint (#2811).
    if (id.endsWith('/src/render/skins/item-image.ts')) return { stage: 'screen', name: 'item-image' };
    // The moves of a playtest match and their controls (#2982): loaded with the playtest card.
    if (id.endsWith('/src/app/playtest.ts')) return { stage: 'screen', name: 'playtest-moves' };
    // The rules and the controls of a match of two against two (#3000): loaded with its set-up screen or its replay.
    if (id.endsWith('/src/app/team.ts')) return { stage: 'screen', name: 'team' };
    // The course of a Bonus Run (#2976): loaded with its screen.
    if (id.endsWith('/src/app/bonus-run.ts')) return { stage: 'screen', name: 'bonus-run-course' };
    // The values behind the performance overlay (#2967): loaded with its screen part once the switch is on.
    if (id.endsWith('/src/app/perf-monitor.ts')) return { stage: 'screen', name: 'perf-monitor' };
    // The pictures of the play tiles (#2812): loaded when the Play screen opens.
    if (id.endsWith('/src/render/mode-scenes.ts')) return { stage: 'screen', name: 'mode-scenes' };
    // The words of the way back into an online match (#2964): loaded with its card, only when a match waits.
    if (id.endsWith('/src/ui/components/online-return-texts.ts')) return { stage: 'screen', name: 'online-return-texts' };
    // The beach pictures of the card screens (#2881): loaded when the first of them opens.
    if (id.endsWith('/src/render/beach-picture.ts')) return { stage: 'screen', name: 'beach-picture' };
    // What plays a watched match (#2895): loaded with the spectator screen.
    if (id.endsWith('/src/app/watched-match.ts')) return { stage: 'screen', name: 'watched-match' };
  }
  return undefined;
};

const preloadLinks = (files: string[]): string => files.map(f => `<link rel="modulepreload" crossorigin href="./${f}">`).join('\n');

/** Emit real nested documents after Vite has resolved the root's relative asset URLs. */
function languageEntriesPlugin(): Plugin {
  let apiOrigin = '';
  return {
    name: 'wobble-language-entries',
    enforce: 'post',
    configResolved(config) { apiOrigin = String(config.env.VITE_API_ORIGIN ?? ''); },
    transformIndexHtml: { order: 'post', handler: rootEntry },
    generateBundle(_options, bundle) {
      const entry = bundle['index.html'];
      if (entry?.type !== 'asset' || typeof entry.source !== 'string') return;
      // The entry script only discovers these chunks after it runs; naming them in the HTML starts the fetch with it.
      const entryChunks = new Set(Object.values(bundle).filter(o => o.type === 'chunk' && o.isEntry).map(o => o.fileName));
      const boot = withImports(bundle, bootChunks(bundle, [/\/src\/app\/bootstrap\.ts$/, /\/src\/app\/wiring\.ts$/]).map(c => c.fileName), entryChunks);
      const root = entry.source.replace('</head>', `${preloadLinks(boot)}\n</head>`);
      entry.source = root;
      const firstLoads: { name: string; lang: string; files: string[] }[] = [];
      const tables = Object.fromEntries(LANGS.map(lang => {
        const files = withImports(bundle, chunkOf(bundle, f => f.endsWith(`/src/i18n/lang/${lang}/start.ts`)).map(c => c.fileName), new Set([...entryChunks, ...boot]));
        if (files.length === 0) throw new Error(`Missing first-load language chunk: ${lang}`);
        return [lang, files];
      }));
      const startupChunks = (browser: typeof LANGS[number], selected = browser) =>
        [...entryChunks, ...boot, ...startupLanguages(browser, selected).flatMap(lang => tables[lang])];
      for (const lang of LANGS) {
        // A language entry knows its table at build time; the root page picks by browser and stays without one.
        const page = root.replace('</head>', `${preloadLinks(tables[lang])}\n</head>`);
        const fileName = `${langPath(lang).slice(1)}index.html`;
        const source = languageEntry(page, lang, true);
        this.emitFile({ type: 'asset', fileName, source });
        // A fresh root visit selects its browser language; a language URL can differ from it.
        firstLoads.push({ name: `index.html (${lang})`, lang, files: firstLoadFiles(bundle, 'index.html', root, startupChunks(lang)) });
        for (const browser of LANGS) {
          const name = browser === lang ? fileName : `${fileName} (browser ${browser})`;
          firstLoads.push({ name, lang, files: firstLoadFiles(bundle, fileName, source, startupChunks(browser, lang)) });
        }
      }
      // `lang` is the language the page shows: its table decides which font subsets load.
      const { stages, unstaged } = lazyStages(bundle, new Set([...entryChunks, ...boot]), stageOf);
      this.emitFile({ type: 'asset', fileName: '.vite/first-load.json', source: JSON.stringify({
        version: 2, production: process.env.WB_DEBUG_HOOK !== '1', apiOrigin, entries: firstLoads, stages, unstaged,
      }, null, 2) });
    },
  };
}

/** sitemap.xml with hreflang alternates, from the same lists as the page heads (#2129); robots.txt is static in public/. */
function sitemapPlugin(): Plugin {
  return {
    name: 'wobble-sitemap',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
    },
  };
}

/**
 * The game draws lipis/flag-icons flags (MIT), and the minifier drops their in-module `@license` comment.
 * MIT asks for the notice in every copy, so the build ships it as `licenses/flag-icons.txt` (tests/deploy/third-party-notices.mjs).
 */
function thirdPartyNoticesPlugin(): Plugin {
  return {
    name: 'wobble-third-party-notices',
    apply: 'build',
    generateBundle() {
      const licence = readFileSync('src/ui/components/FLAG-ICONS-LICENSE.txt', 'utf8');
      const source = 'flag-icons by Panayiotis Lipiridis, https://github.com/lipis/flag-icons\n'
        + 'Flags from flags/4x3, commit ac7e0eb3259eb62aa6100c435607e2fe03896a97, unchanged SVG.\n\n';
      this.emitFile({ type: 'asset', fileName: 'licenses/flag-icons.txt', source: source + licence });
    },
  };
}

const BUILD_ID = buildId();

const DEPLOY_TESTS = 'tests/unit/deploy/**/*.test.ts';

export default defineConfig({
  base: './',
  // WB_DEBUG_HOOK=1 (pnpm build:test, build:cloud:test) keeps the `?wbdebug=1` test hook; every other build drops it.
  define: { __WB_BUILD__: JSON.stringify(BUILD_ID), __WB_DEBUG_HOOK__: JSON.stringify(process.env.WB_DEBUG_HOOK === '1') },
  // Not the `node_modules/@wobble/shared` link: worktrees share it, and it leads into one of them.
  resolve: { alias: sharedAliases },
  plugins: [versionPlugin(), languageEntriesPlugin(), sitemapPlugin(), thirdPartyNoticesPlugin(), buildIdFilePlugin(BUILD_ID)],
  build: {
    target: 'es2022',
    outDir: 'dist',
    // Flags stay files: inlined as data URLs they would land back in the first-load JS (#1878).
    // Recordings too: most are under Vite's 4 KB limit (#2877).
    assetsInlineLimit: file => (/\/src\/(render\/icons\/flags\/[^/]+\.svg|audio\/sounds\/[^/]+\.mp3)$/.test(posix(file)) ? false : undefined),
    rollupOptions: {
      // A table chunk would otherwise be called "index-<hash>": name it after its language.
      output: { chunkFileNames: chunk => `assets/${langChunkName(chunk.facadeModuleId) ?? '[name]'}-[hash].js` },
    },
  },
  server: {
    // The signaling server (pnpm -F @wobble/server dev); Caddy does the same in production.
    proxy: { '/api': { target: 'http://127.0.0.1:3000', ws: true, rewrite: path => path.replace(/^\/api/, '') } },
  },
  test: {
    // The deploy tests run after all others: each one is a chain of real process starts. Rounds run the
    // tests at low priority, and beside our own workers one 0.5 s script run took over 30 s (#2999).
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], exclude: [...configDefaults.exclude, DEPLOY_TESTS] } },
      { extends: true, test: { name: 'deploy', include: [DEPLOY_TESTS], sequence: { groupOrder: 1 } } },
    ],
    environment: 'node',
    fsModuleCachePath: vitestCachePath,
    // pnpm test:coverage: per-directory report, no global gate. Storage has a floor a few
    // points under the measured baseline (lines 97.4, branches 92.3, statements 93.8, functions 95.3).
    coverage: {
      provider: 'v8',
      include: ['src/storage/**/*.ts', 'src/net/**/*.ts', 'src/sim/**/*.ts', 'src/profile/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        'src/storage/**': { lines: 95, branches: 90, statements: 91, functions: 93 },
      },
    },
    setupFiles: ['tests/unit/setup-i18n.ts', 'tests/unit/setup-skin-parts.ts', 'tests/unit/setup-game-view.ts'],
  },
});
