import '../../styles/components/search-field.css';
import type { TextKey } from '../../i18n';
import { esc } from '../dom';

const SEARCH_PATH = '<circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 6 6"/>';
/** The magnifying glass of the search field and of a button that opens one. */
export const searchIcon = (className: string): string => `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true" focusable="false">${SEARCH_PATH}</svg>`;
const CLEAR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg>';

/**
 * A search field: magnifying glass, text field and a button that empties it. The screen owns the text, shows the field (it starts
 * hidden) and the empty button. Ids: `id`, `id-text`, `id-clear`.
 */
export function searchFieldHtml(id: string, { label, clear, maxLength }: { label: TextKey; clear: TextKey; maxLength: number }): string {
  const i = esc(id);
  return `<div id="${i}" class="search-field" role="search" hidden>${searchIcon('search-field-icon')}<input id="${i}-text" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="${maxLength}" data-i18n-placeholder="${label}" data-i18n-aria-label="${label}"><button id="${i}-clear" class="search-field-clear" type="button" data-i18n-aria-label="${clear}" hidden>${CLEAR_ICON}</button></div>`;
}
