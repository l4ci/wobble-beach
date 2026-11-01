import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $ } from '../dom';

/** `def` is registered with the router by app.js in precedence order (DOM mount order differs). */
export interface ScreenHandle { el: HTMLElement; def: ScreenDef; render(): void }
export type ScreenFactory = (root: HTMLElement, ctx: UiContext) => ScreenHandle;

/** Inserts a screen's markup into `root`, before the card area (#cardwrap). */
export function insertScreen(root: HTMLElement, id: string, html: string): HTMLElement {
  const anchor = root.querySelector('#cardwrap');
  if (anchor) anchor.insertAdjacentHTML('beforebegin', html);
  else root.insertAdjacentHTML('beforeend', html);
  return $(id);
}

/** Appends a card screen (onboarding, profile, credits, settings) to #cardwrap, which stays in index.html with `.ptitle`. */
export function insertCard(root: HTMLElement, id: string, html: string): HTMLElement {
  root.insertAdjacentHTML('beforeend', html);
  return $(id);
}

/** Inserts body-level markup (sticks, tournament overlay, control hint) before a mount point that stays in index.html. */
export function insertBefore(anchorId: string, id: string, html: string): HTMLElement {
  $(anchorId).insertAdjacentHTML('beforebegin', html);
  return $(id);
}
