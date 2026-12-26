/**
 * Imprint and privacy links for Settings › About and the Account window (#1378). Real anchors to the static pages; they
 * open in a new tab so a running game or a typed e-mail address stays where it is. Every language except German
 * links to the English translation and carries the notice that the German version governs.
 */
import { getLang, t, type Lang } from '../../i18n';
import { legalHref } from './paths';

/** Markup of the link row's host; `renderLegalLinks` fills it. */
export const legalLinksHost = (id: string): string => `<p class="legal-links" id="${id}"></p>`;

/**
 * The row for the current language: labels, targets and notice all come from the one `getLang()` read here. `notice: false`
 * leaves the translation notice out (the onboarding, #2163); the legal pages themselves always carry it.
 */
export function legalLinksInner({ notice = true }: { notice?: boolean } = {}): string {
  const lang = getLang();
  const link = (kind: 'imprint' | 'privacy'): string =>
    `<a href="${legalHref(lang, kind)}" target="_blank" rel="noopener"${lang === 'de' ? '' : ' hreflang="en"'}>${t(`legal.${kind}`)}</a>`;
  return `${link('imprint')}<span aria-hidden="true"> · </span>${link('privacy')}`
    + (lang === 'de' || !notice ? '' : `<small class="legal-links-note">${t('legal.notice')}</small>`);
}

const rendered = new WeakMap<HTMLElement, Lang>();

/** Fills the row for the current language; an unchanged language leaves the anchors (and their focus) alone. */
export function renderLegalLinks(host: HTMLElement, options?: { notice?: boolean }): void {
  const lang = getLang();
  if (rendered.get(host) === lang) return;
  host.innerHTML = legalLinksInner(options);
  rendered.set(host, lang);
}
