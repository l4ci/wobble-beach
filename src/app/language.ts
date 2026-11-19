import { detectLang, getLang, isLoaded, languageFromPath, loadLangWithFallback, onLangChange, setLang } from '../i18n';
import { langPath } from '../i18n/registry';
import type { BrowserLanguages } from '../i18n/registry';
import type { Lang } from '../i18n';
import { LANGUAGE_ALTERNATES, languageMetadata, languageUrl } from '../config/language-meta';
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

/** Seitenkopf in der aktiven Sprache: `<html lang>`, Titel, Beschreibung, Open Graph und Twitter-Karte. */
export function applyDocumentLanguage(doc: Document = document): void {
  const lang = getLang(), meta = languageMetadata(lang);
  doc.documentElement.lang = lang;
  doc.title = meta.title;
  const set = (sel: string, value: string) => doc.querySelector(sel)?.setAttribute('content', value);
  set('meta[name="description"]', meta.description);
  set('meta[property="og:title"]', meta.title);
  set('meta[name="twitter:title"]', meta.title);
  set('meta[property="og:description"]', meta.shortDescription);
  set('meta[name="twitter:description"]', meta.shortDescription);
  set('meta[property="og:locale"]', meta.ogLocale);
  set('meta[property="og:url"]', languageUrl(lang));
  doc.querySelector('link[rel="canonical"]')?.setAttribute('href', languageUrl(lang));
  for (const alternate of LANGUAGE_ALTERNATES) {
    doc.querySelector(`link[rel="alternate"][hreflang="${alternate.lang}"]`)?.setAttribute('href', alternate.href);
  }
}

/**
 * Bei jedem Sprachwechsel: Seitenkopf, alle `data-i18n`-Texte (auch versteckte Screens), dann die sichtbaren Screens
 * neu zeichnen (Texte, die `render()` aus Daten baut). Gibt die Abmeldung zurück.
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
      try { await loadLangWithFallback(lang); } catch { return false; }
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
      void loadLangWithFallback(lang).then(() => { if (current === generation) setLang(lang); }, () => undefined);
    },
  });
}

/** Sprache setzen (Browser-Erkennung beim Start, gespeicherte Wahl nach dem Laden, Umschalter). */
export async function applyLanguage(saved: Lang | null, browser: BrowserLanguages = navigator.languages?.length ? navigator.languages : navigator.language, urlLang: Lang | null = null): Promise<void> {
  const lang = resolveLang(saved, browser, urlLang);
  await loadLangWithFallback(lang);
  setLang(lang);
}
