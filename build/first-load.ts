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

/** Files fetched for one document/language: HTML, startup JS and its CSS, plus explicit HTML preloads. */
export function firstLoadFiles(bundle: Bundle, document: string, html: string, roots: string[]): string[] {
  const files = new Set([document]);
  for (const name of withImports(bundle, roots)) {
    files.add(name);
    const chunk = bundle[name];
    if (chunk.type === 'chunk') chunk.viteMetadata?.importedCss.forEach(css => files.add(css));
  }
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
