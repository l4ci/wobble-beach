import type { ScreenDef } from '../router';
import { $ } from '../dom';

/** `def` is registered with the router by app.js in precedence order (DOM mount order differs). */
export interface ScreenHandle { el: HTMLElement; def: ScreenDef; render(): void }
/** A screen that settles session values once on entry (`prepare`) so that `render` only reads them (#2217). */
export interface PreparedScreenHandle extends ScreenHandle { prepare(): void }
/** The match setup: `startNow` starts the prepared match with the saved settings, or answers false when a control must be chosen first (#3080). */
export interface MatchSetupHandle extends PreparedScreenHandle { startNow(): boolean }
/** Any screen a caller can open: `prepare` is present only on screens that settle session values on entry. */
export type EnterableScreen = Pick<ScreenHandle, 'render'> & {
  prepare?(): void;
  /** A screen over another one without an address of its own: the history's Back closes it. */
  close?(): void;
};
/** Opens a screen: prepare, then render. Every entry path uses it; a redraw of a visible screen calls `render` alone (#2217). */
export function enterScreen(screen: EnterableScreen): void { screen.prepare?.(); screen.render(); }

/** Inserts a screen's markup into `root`, before the card area (#cardwrap). */
export function insertScreen(root: HTMLElement, id: string, html: string): HTMLElement {
  const anchor = root.querySelector('#cardwrap');
  if (anchor) anchor.insertAdjacentHTML('beforebegin', html);
  else root.insertAdjacentHTML('beforeend', html);
  return $(id);
}

/**
 * Appends a card screen (onboarding, profile, credits, settings) to #cardwrap, which stays in index.html with `.ptitle`.
 * Every card is a dialog named by the shared title (#m-title); a card whose title stays empty names itself with
 * `data-i18n-aria-label` in its markup.
 */
export function insertCard(root: HTMLElement, id: string, html: string): HTMLElement {
  const named = /^\s*<[^>]*data-i18n-aria-label/.test(html);   // own label on the root tag only
  root.insertAdjacentHTML('beforeend', html.replace(/^(\s*<\w+)/, `$1 role="dialog"${named ? '' : ' aria-labelledby="m-title"'}`));
  return $(id);
}

/** Writes the shared ribbon title (#m-title) of the open card; an empty text clears it. Unchanged text leaves the node alone. */
export function setCardTitle(text: string): void {
  const title = $('m-title');
  if (title.textContent !== text) title.textContent = text;
}

/** Inserts body-level markup (sticks, tournament overlay, control hint) before a mount point that stays in index.html. */
export function insertBefore(anchorId: string, id: string, html: string): HTMLElement {
  $(anchorId).insertAdjacentHTML('beforebegin', html);
  return $(id);
}

/**
 * Code behind a hidden tab, fetched when the tab first shows (#2089). `ready` answers the module once it arrived;
 * `use` runs `then` at once when ready, else after the fetch (dropped when the player moved on meanwhile).
 */
export interface LazyPart<T> {
  ready(): T | null;
  use(then: (module: T) => void): void;
}
