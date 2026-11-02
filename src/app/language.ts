import { detectLang, getLang, onLangChange, setLang, t } from '../i18n';
import type { Lang } from '../i18n';
import { applyI18n } from '../ui/i18n-dom';

/** Wirksame Sprache: gespeicherte Wahl, sonst die des Browsers (`navigator.language`), sonst Englisch. */
export const resolveLang = (saved: Lang | null, browser: string | null | undefined): Lang => saved ?? detectLang(browser);

/** Seitenkopf in der aktiven Sprache: `<html lang>`, Titel, Beschreibung, Open Graph und Twitter-Karte. */
export function applyDocumentLanguage(doc: Document = document): void {
  doc.documentElement.lang = getLang();
  doc.title = t('meta.title');
  const set = (sel: string, value: string) => doc.querySelector(sel)?.setAttribute('content', value);
  set('meta[name="description"]', t('meta.description'));
  set('meta[property="og:title"]', t('meta.title'));
  set('meta[name="twitter:title"]', t('meta.title'));
  set('meta[property="og:description"]', t('meta.shortDescription'));
  set('meta[name="twitter:description"]', t('meta.shortDescription'));
  set('meta[property="og:locale"]', t('meta.ogLocale'));
}

/**
 * Bei jedem Sprachwechsel: Seitenkopf, alle `data-i18n`-Texte (auch versteckte Screens), dann die sichtbaren Screens
 * neu zeichnen (Texte, die `render()` aus Daten baut). Gibt die Abmeldung zurück.
 */
export function installLanguageEffects(d: { rerenderVisible(): void; doc?: Document }): () => void {
  const doc = d.doc ?? document;
  return onLangChange(() => { applyDocumentLanguage(doc); applyI18n(doc); d.rerenderVisible(); });
}

/** Publish only after the queued save settles, so a reload after the visible change retains the choice. */
export function createSetLanguage(d: { session: { lang: Lang | null }; saveSettings(): Promise<unknown> }): (lang: Lang) => Promise<void> {
  let generation = 0;
  return async lang => {
    const current = ++generation;
    d.session.lang = lang;
    await d.saveSettings();
    if (current === generation) setLang(lang);
  };
}

/** Sprache setzen (Browser-Erkennung beim Start, gespeicherte Wahl nach dem Laden, Umschalter). */
export function applyLanguage(saved: Lang | null, browser: string | null | undefined = navigator.language): void {
  setLang(resolveLang(saved, browser));
}
