import { posix } from 'node:path';
import { DEFAULT_LANG, FALLBACK_LANG, type Lang } from '../src/i18n/registry';

/** main.ts starts browser + URL tables; createHost/applyLanguage also load their fallbacks. */
export function startupLanguages(browser: Lang, selected: Lang = browser): Lang[] {
  const langs = new Set([browser, selected]);
  if ([browser, selected].some(lang => lang !== DEFAULT_LANG && lang !== FALLBACK_LANG)) {
    langs.add(DEFAULT_LANG);
    langs.add(FALLBACK_LANG);
  }
  return [...langs];
}

type BuiltFile = { type: 'asset' } | {
  type: 'chunk';
  imports: string[];
  isDynamicEntry?: boolean;
  facadeModuleId?: string | null;
  moduleIds?: string[];
  viteMetadata?: { importedCss: Set<string> };
};
type Bundle = Record<string, BuiltFile>;

/** Static closure only: dynamic imports are included when the startup code explicitly names their roots. */
export function withImports(bundle: Bundle, roots: string[], skip = new Set<string>()): string[] {
  const seen = new Set<string>();
  const visit = (name: string) => {
    const chunk = bundle[name];
    if (seen.has(name) || skip.has(name) || chunk?.type !== 'chunk') return;
    seen.add(name);
    chunk.imports.forEach(visit);
  };
  roots.forEach(visit);
  return [...seen];
}

/** Static closure of `roots` outside `skip`, plus the CSS those chunks import. */
function withCss(bundle: Bundle, roots: string[], skip?: Set<string>): Set<string> {
  const files = new Set<string>();
  for (const name of withImports(bundle, roots, skip)) {
    files.add(name);
    const chunk = bundle[name];
    if (chunk.type === 'chunk') chunk.viteMetadata?.importedCss.forEach(css => files.add(css));
  }
  return files;
}

/** Files fetched for one document/language: HTML, startup JS and its CSS, plus explicit HTML preloads. */
export function firstLoadFiles(bundle: Bundle, document: string, html: string, roots: string[]): string[] {
  const files = new Set([document, ...withCss(bundle, roots)]);
  // These are Vite's generated tags, not arbitrary user HTML. Canonical and social links are not fetched resources.
  for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
    const rel = /\brel="([^"]+)"/.exec(tag)?.[1];
    const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
    if (!href || !['preload', 'modulepreload', 'stylesheet'].includes(rel ?? '')) continue;
    if (/^(?:[a-z]+:|\/\/)/i.test(href)) throw new Error(`Cannot measure external first-load resource: ${href}`);
    files.add(href.startsWith('/') ? href.slice(1) : posix.join(posix.dirname(document), href));
  }
  return [...files].sort();
}

export const LAZY_STAGES = ['game-view', 'screen', 'language', 'parts'] as const;
export type LazyStage = typeof LAZY_STAGES[number];
export type StageRow = { name: string; files: string[] };

/**
 * Rows of the stages loaded after the menu: each dynamic chunk `stageOf` places, with its static imports and CSS that
 * `loaded` (the menu's entry and boot chunks) does not hold. A chunk two rows share counts in both: either may load first.
 * `unstaged` lists dynamic chunks `stageOf` does not place and chunks no row and no menu reaches, so new lazy code gets a budget.
 */
export function lazyStages(
  bundle: Bundle, loaded: Set<string>, stageOf: (moduleIds: string[]) => { stage: LazyStage; name: string } | undefined,
): { stages: Record<LazyStage, StageRow[]>; unstaged: string[] } {
  const stages: Record<LazyStage, StageRow[]> = { 'game-view': [], screen: [], language: [], parts: [] };
  const reached = new Set(loaded), unstaged = new Set<string>();
  for (const [name, chunk] of Object.entries(bundle)) {
    if (chunk.type !== 'chunk' || !chunk.isDynamicEntry || loaded.has(name)) continue;
    // The facade names the chunk when Rollup sets one (#1878: not always on a dynamic entry).
    const ids = [...(chunk.facadeModuleId ? [chunk.facadeModuleId] : []), ...(chunk.moduleIds ?? [])];
    const place = stageOf(ids.map(id => id.split('\\').join('/')));
    if (!place) { unstaged.add(name); continue; }
    const files = withCss(bundle, [name], loaded);
    files.forEach(f => reached.add(f));
    stages[place.stage].push({ name: place.name, files: [...files].sort() });
  }
  for (const [name, chunk] of Object.entries(bundle)) if (chunk.type === 'chunk' && !reached.has(name)) unstaged.add(name);
  return { stages, unstaged: [...unstaged].sort() };
}
