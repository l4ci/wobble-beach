import { detectLang, getLang, isLoaded, languageFromPath, loadLang, onLangChange, setLang } from '../i18n';
import { langPath } from '../i18n/registry';
import type { BrowserLanguages } from '../i18n/registry';
import type { Lang } from '../i18n';
import { LANGUAGE_ALTERNATES, ROOT_URL, languageMetadata, languageUrl } from '../config/language-meta';
import { applyI18n } from '../ui/i18n-dom';

/** URL language applies for this visit; only selector changes persist a preference. */
export const resolveLang = (saved: Lang | null, browser: BrowserLanguages, urlLang: Lang | null = null): Lang => urlLang ?? saved ?? detectLang(browser);

export { languageFromPath };

/** Only the public root and existing language directories can change entry paths. */
export function languagePath(path: string, lang: Lang): string {
  if (path === '/') return langPath(lang);
  if (path.endsWith('/index.html')) return path;
  const previous = languageFromPath(path);
  return previous ? path.slice(0, -langPath(previous).length) + langPath(lang) : path;
}

/** Path the document was entered at; later history rewrites (`/` to `/en/`) do not make it another document. */
const ENTRY_PATH = typeof location === 'undefined' ? '/' : location.pathname;

/**
 * Page head in the active language: `<html lang>`, title, description, Open Graph and Twitter card.
 * A document entered at the root is the x-default and keeps its own canonical and og:url; a language entry follows the language.
 */
export function applyDocumentLanguage(doc: Document = document, entryPath: string = ENTRY_PATH): void {
  const lang = getLang(), meta = languageMetadata(lang);
  const pageUrl = languageFromPath(entryPath) ? languageUrl(lang) : ROOT_URL;
  doc.documentElement.lang = lang;
  doc.title = meta.title;
  const set = (sel: string, value: string) => doc.querySelector(sel)?.setAttribute('content', value);
  set('meta[name="description"]', meta.description);
  set('meta[property="og:title"]', meta.title);
  set('meta[name="twitter:title"]', meta.title);
  set('meta[property="og:description"]', meta.shortDescription);
  set('meta[name="twitter:description"]', meta.shortDescription);
  set('meta[property="og:locale"]', meta.ogLocale);
  set('meta[property="og:image:alt"]', meta.imageAlt);
  set('meta[property="og:url"]', pageUrl);
  doc.querySelector('link[rel="canonical"]')?.setAttribute('href', pageUrl);
  for (const alternate of LANGUAGE_ALTERNATES) {
    doc.querySelector(`link[rel="alternate"][hreflang="${alternate.lang}"]`)?.setAttribute('href', alternate.href);
  }
}

/**
 * On every language change: redraw the page head, all `data-i18n` texts (hidden screens too), then the visible screens
 * (texts that `render()` builds from data). Returns the unsubscribe.
 */
export function installLanguageEffects(d: { rerenderVisible(): void; doc?: Document }): () => void {
  const doc = d.doc ?? document;
  return onLangChange(() => { applyDocumentLanguage(doc); applyI18n(doc); d.rerenderVisible(); });
}

/**
 * Publish after the queued save so reload retains the visible choice.
 * applyFromUrl is for explicit document entry, never history traversal.
 */
/** Resolves true when this call changed the shown language (not for the language already shown, nor a superseded choice). */
export type SetLanguage = ((lang: Lang) => Promise<boolean>) & { applyFromUrl(lang: Lang): void };

export function createSetLanguage(d: { session: { lang: Lang | null }; saveSettings(): Promise<unknown>; onAccepted?(lang: Lang): void }): SetLanguage {
  let generation = 0;
  const select = async (lang: Lang): Promise<boolean> => {
    const current = ++generation;
    // The old language stays on screen until the new table has arrived; an offline switch changes and saves nothing.
    if (!isLoaded(lang)) {
      try { await loadLang(lang); } catch { return false; }
      if (current !== generation) return false;
    }
    d.session.lang = lang;
    await d.saveSettings();
    if (current !== generation) return false;
    const changed = lang !== getLang();
    setLang(lang);
    // Effects may synchronously navigate; honor a newer URL language in that case too.
    if (current === generation) d.onAccepted?.(lang);
    return changed;
  };
  return Object.assign(select, {
    applyFromUrl(lang: Lang) {
      const current = ++generation;
      if (isLoaded(lang)) { setLang(lang); return; }
      void loadLang(lang).then(() => { if (current === generation) setLang(lang); }, () => undefined);
    },
  });
}

/** Sets the language (browser detection at start, stored choice after loading, selector). */
export async function applyLanguage(saved: Lang | null, browser: BrowserLanguages = navigator.languages?.length ? navigator.languages : navigator.language, urlLang: Lang | null = null): Promise<void> {
  const lang = resolveLang(saved, browser, urlLang);
  await loadLang(lang);
  setLang(lang);
}
